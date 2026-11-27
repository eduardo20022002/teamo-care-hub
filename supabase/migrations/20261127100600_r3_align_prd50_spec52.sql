-- ============================================================================
-- R3-51 · Alinhamento com o PRD 50 e a especificação de telas 52 (27/11).
-- Lacunas encontradas depois das migrações 100000-100500:
--  F1: conflito também por sala e por criança; cobertura com quem decidiu e
--      aceite do particular; motivo em toda troca de status; recado da sessão
--      já na fatia 1 (sem registro estruturado); alertas persistidos e
--      idempotentes; motivo da revogação; um convite aberto por paciente;
--      finalidades novas no consentimento; chaves da clínica.
--  F2: pedido médico; status "rascunho/parcial" da autorização; sessão fora da
--      validade não consome saldo; projeção de esgotamento; orientação para
--      casa; visto do supervisor; comportamentos; "mês conferido";
--      regras V03, V04, V14 e V18; senha da guia fora do alcance do cliente.
-- Só TEAmo - Dev até aprovação (produção = nível C).
-- ============================================================================

-- ── F1 · Chaves da clínica ──────────────────────────────────────────────────
ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS family_sees_insurance     boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS require_supervisor_review boolean NOT NULL DEFAULT false;

-- ── F1 · Conflito por sala e por criança (além do terapeuta) ────────────────
-- Mesmo início = bloqueio no banco; sobreposição parcial = checagem na ServerFn
-- (createRecurringScheduleServer/createSessionServer), que sugere o próximo livre.
CREATE UNIQUE INDEX IF NOT EXISTS clinic_sessions_room_slot_uq
  ON public.clinic_sessions (room_id, session_date, start_time)
  WHERE room_id IS NOT NULL AND status NOT IN ('cancelada_clinica','cancelada_terapeuta');
CREATE UNIQUE INDEX IF NOT EXISTS clinic_sessions_patient_slot_uq
  ON public.clinic_sessions (patient_id, session_date, start_time)
  WHERE patient_id IS NOT NULL AND status NOT IN ('cancelada_clinica','cancelada_terapeuta');

-- ── F1 · Duração, motivos e cobertura ───────────────────────────────────────
ALTER TABLE public.clinic_sessions DROP CONSTRAINT IF EXISTS clinic_sessions_duration_list;
ALTER TABLE public.clinic_sessions ADD CONSTRAINT clinic_sessions_duration_list
  CHECK (duration_minutes IS NULL OR duration_minutes IN (30,40,45,50,60,90,120,180)) NOT VALID;

ALTER TABLE public.clinic_sessions DROP CONSTRAINT IF EXISTS clinic_sessions_absence_reason_code_check;
ALTER TABLE public.clinic_sessions ADD CONSTRAINT clinic_sessions_absence_reason_code_check
  CHECK (absence_reason_code IS NULL OR absence_reason_code IN
    ('doenca','consulta_medica','compromisso_familiar','imprevisto','transporte','clima','escola','sem_aviso',
     'terapeuta_ausente','clinica_cancelou','feriado','pedido_familia','outro'));

ALTER TABLE public.clinic_sessions
  ADD COLUMN IF NOT EXISTS status_change_reason text CHECK (status_change_reason IS NULL OR length(status_change_reason) <= 200),
  ADD COLUMN IF NOT EXISTS coverage_decided_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS coverage_decided_at timestamptz,
  ADD COLUMN IF NOT EXISTS private_agreed_guardian_id uuid REFERENCES public.patient_guardians(id),
  ADD COLUMN IF NOT EXISTS private_agreed_at timestamptz;
-- A5: agendar além do saldo não bloqueia, mas exige motivo; particular exige aceite registrado.
ALTER TABLE public.clinic_sessions DROP CONSTRAINT IF EXISTS clinic_sessions_coverage_reason;
ALTER TABLE public.clinic_sessions ADD CONSTRAINT clinic_sessions_coverage_reason
  CHECK (coverage_status <> 'sem_cobertura' OR coverage_note IS NOT NULL) NOT VALID;
ALTER TABLE public.clinic_sessions DROP CONSTRAINT IF EXISTS clinic_sessions_private_agreed;
ALTER TABLE public.clinic_sessions ADD CONSTRAINT clinic_sessions_private_agreed
  CHECK (coverage_status <> 'particular' OR private_agreed_at IS NOT NULL) NOT VALID;
DROP TRIGGER IF EXISTS trg_same_clinic_private_agreed_guardian_id ON public.clinic_sessions;
CREATE TRIGGER trg_same_clinic_private_agreed_guardian_id
  BEFORE INSERT OR UPDATE OF private_agreed_guardian_id, clinic_id ON public.clinic_sessions
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference('private_agreed_guardian_id', 'patient_guardians');

-- Histórico com motivo.
ALTER TABLE public.clinic_session_status_history ADD COLUMN IF NOT EXISTS reason text;
CREATE OR REPLACE FUNCTION public.clinic_sessions_log_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.clinic_session_status_history (clinic_id, session_id, from_status, to_status,
        absence_reason_code, reason, changed_by)
    VALUES (NEW.clinic_id, NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
        NEW.absence_reason_code, NEW.status_change_reason, NEW.status_changed_by);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.clinic_sessions_log_status() FROM PUBLIC, anon, authenticated;

-- Profissional também pode registrar o motivo da troca na própria sessão.
CREATE OR REPLACE FUNCTION public.clinic_sessions_guard_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE k text[] := ARRAY['status','absence_reason_code','absence_reason_text','absence_notified_at','absence_notified_by',
                          'actual_start','actual_end','notes','updated_at','status_changed_by','status_changed_at','status_change_reason'];
BEGIN
  IF auth.uid() IS NULL OR public.has_clinic_role(OLD.clinic_id, ARRAY['coordinator','receptionist']) THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - k) IS DISTINCT FROM (to_jsonb(OLD) - k) THEN
    RAISE EXCEPTION 'Profissional só altera presença e horário real da sessão' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.clinic_sessions_guard_update() FROM PUBLIC, anon, authenticated;

-- ── F1 · Recado da sessão para a família (sem IA; F1-11) ────────────────────
CREATE TABLE IF NOT EXISTS public.clinic_session_family_notes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id        uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  session_id       uuid NOT NULL REFERENCES public.clinic_sessions(id) ON DELETE RESTRICT,
  author_user_id   uuid NOT NULL REFERENCES auth.users(id),
  body             text NOT NULL CHECK (length(body) BETWEEN 1 AND 400),
  status           text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','publicado','despublicado')),
  published_at     timestamptz,
  unpublished_by   uuid REFERENCES auth.users(id),
  unpublished_at   timestamptz,
  unpublish_reason text CHECK (unpublish_reason IS NULL OR length(unpublish_reason) <= 200),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'despublicado' OR (unpublished_by IS NOT NULL AND unpublished_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS csfn_session_uq ON public.clinic_session_family_notes (session_id);
DROP TRIGGER IF EXISTS trg_same_clinic_session_id ON public.clinic_session_family_notes;
CREATE TRIGGER trg_same_clinic_session_id BEFORE INSERT OR UPDATE OF session_id, clinic_id ON public.clinic_session_family_notes
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference('session_id', 'clinic_sessions');
ALTER TABLE public.clinic_session_family_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clinic_session_family_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.clinic_session_family_notes TO authenticated;
GRANT ALL ON public.clinic_session_family_notes TO service_role;
CREATE POLICY csfn_select ON public.clinic_session_family_notes
  FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.clinic_sessions s WHERE s.id = session_id));
CREATE POLICY csfn_insert ON public.clinic_session_family_notes
  FOR INSERT TO authenticated WITH CHECK (
    author_user_id = auth.uid() AND status = 'rascunho'
    AND EXISTS (SELECT 1 FROM public.clinic_sessions s WHERE s.id = session_id AND s.status = 'realizada'
                  AND (s.therapist_user_id = auth.uid() OR public.has_clinic_role(s.clinic_id, ARRAY['coordinator']))));
CREATE POLICY csfn_update_author ON public.clinic_session_family_notes
  FOR UPDATE TO authenticated USING (author_user_id = auth.uid() AND status = 'rascunho')
  WITH CHECK (author_user_id = auth.uid() AND status IN ('rascunho','publicado'));
-- Despublicar: só coordenação, pela ServerFn (auditada); nenhuma policy de cliente para isso.

-- ── F1 · Alertas persistidos (job diário idempotente; F1-07, F1-14) ─────────
CREATE TABLE IF NOT EXISTS public.clinic_alerts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id        uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  kind             text NOT NULL CHECK (kind IN ('autorizacao_vencendo','saldo_insuficiente','sessao_sem_autorizacao',
                                                 'carteirinha_vencendo','pedido_medico_vencendo','contador_divergente')),
  patient_id       uuid REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  authorization_id uuid REFERENCES public.insurance_authorizations(id) ON DELETE RESTRICT,
  session_id       uuid REFERENCES public.clinic_sessions(id) ON DELETE SET NULL,
  milestone        text NOT NULL DEFAULT '' CHECK (length(milestone) <= 20),   -- ex.: '30d','15d','7d'
  dedupe_key       text GENERATED ALWAYS AS (kind || ':' || coalesce(authorization_id::text, session_id::text, patient_id::text, '') || ':' || milestone) STORED,
  detail           jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  handled_by       uuid REFERENCES auth.users(id),
  handled_at       timestamptz,
  UNIQUE (clinic_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS clinic_alerts_open_idx ON public.clinic_alerts (clinic_id, created_at DESC) WHERE handled_at IS NULL;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('patient_id','patient_profiles'), ('authorization_id','insurance_authorizations'),
                                 ('session_id','clinic_sessions')) AS t(col, ref) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.clinic_alerts', 'trg_same_clinic_' || r.col);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I, clinic_id ON public.clinic_alerts '
                   'FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference(%L, %L)',
                   'trg_same_clinic_' || r.col, r.col, r.col, r.ref);
  END LOOP;
END $$;
ALTER TABLE public.clinic_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clinic_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.clinic_alerts TO authenticated;
GRANT UPDATE (handled_by, handled_at) ON public.clinic_alerts TO authenticated;
GRANT ALL ON public.clinic_alerts TO service_role;
CREATE POLICY clinic_alerts_select ON public.clinic_alerts
  FOR SELECT TO authenticated USING (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']));
CREATE POLICY clinic_alerts_handle ON public.clinic_alerts
  FOR UPDATE TO authenticated USING (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']))
  WITH CHECK (handled_by = auth.uid());

-- ── F1 · Convite e revogação ────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS patient_link_invites_open_uq
  ON public.patient_link_invites (patient_id) WHERE used_at IS NULL AND revoked_at IS NULL;
ALTER TABLE public.patient_child_links
  ADD COLUMN IF NOT EXISTS revoke_reason_code text CHECK (revoke_reason_code IS NULL OR revoke_reason_code IN
    ('alta','mudou_de_clinica','pedido_familia','outro')),
  ADD COLUMN IF NOT EXISTS family_notified_at timestamptz;   -- aviso de "desfeito" mostrado uma vez

-- Finalidades: caixa 2 do termo (ver saldo do plano), comprovar atendimento ao
-- plano (F2-07), lembretes (F2-11). Texto e base legal: Segurança + advogado.
ALTER TABLE public.consent_records DROP CONSTRAINT IF EXISTS consent_records_purpose_check;
ALTER TABLE public.consent_records ADD CONSTRAINT consent_records_purpose_check CHECK (purpose IN
  ('dados_saude_crianca','compartilhar_profissionais','compartilhar_link_externo','comunicacoes',
   'vinculo_clinica','ver_convenio_familia','comprovar_atendimento_plano','lembretes_clinica'));

-- ── F2 · Pedido médico ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.medical_referrals (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id         uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  patient_id        uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  physician_name    text NOT NULL CHECK (length(physician_name) BETWEEN 3 AND 160),
  council_code      text NOT NULL DEFAULT 'CRM' CHECK (length(council_code) <= 10),
  council_number    text NOT NULL CHECK (length(council_number) <= 20),
  council_state     char(2) NOT NULL,
  icd_codes         text[] NOT NULL CHECK (cardinality(icd_codes) BETWEEN 1 AND 5),
  issued_at         date NOT NULL,
  valid_until       date,
  modalities        jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(modalities) = 'array'),  -- [{specialty, sessions_per_week}]
  clinical_indication text CHECK (clinical_indication IS NULL OR length(clinical_indication) <= 500),
  storage_path      text CHECK (storage_path IS NULL OR length(storage_path) <= 300),   -- só link assinado
  created_by        uuid REFERENCES auth.users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  archived_at       timestamptz,
  CHECK (valid_until IS NULL OR valid_until >= issued_at)
);
CREATE INDEX IF NOT EXISTS medical_referrals_patient_idx ON public.medical_referrals (patient_id, issued_at DESC);
DROP TRIGGER IF EXISTS trg_same_clinic_patient_id ON public.medical_referrals;
CREATE TRIGGER trg_same_clinic_patient_id BEFORE INSERT OR UPDATE OF patient_id, clinic_id ON public.medical_referrals
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference('patient_id', 'patient_profiles');
ALTER TABLE public.medical_referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.medical_referrals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.medical_referrals TO authenticated;
GRANT ALL ON public.medical_referrals TO service_role;
CREATE POLICY medical_referrals_select ON public.medical_referrals
  FOR SELECT TO authenticated USING (
    has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']) OR can_read_patient_clinical(patient_id));
CREATE POLICY medical_referrals_insert ON public.medical_referrals
  FOR INSERT TO authenticated WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']));
CREATE POLICY medical_referrals_update ON public.medical_referrals
  FOR UPDATE TO authenticated USING (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']))
  WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']));

-- ── F2 · Autorização: pedido médico, status, negativa, senha protegida ──────
ALTER TABLE public.insurance_authorizations
  ADD COLUMN IF NOT EXISTS referral_id uuid REFERENCES public.medical_referrals(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS denial_reason_text text CHECK (denial_reason_text IS NULL OR length(denial_reason_text) <= 300);
DROP TRIGGER IF EXISTS trg_same_clinic_referral_id ON public.insurance_authorizations;
CREATE TRIGGER trg_same_clinic_referral_id BEFORE INSERT OR UPDATE OF referral_id, clinic_id ON public.insurance_authorizations
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference('referral_id', 'medical_referrals');
ALTER TABLE public.insurance_authorizations DROP CONSTRAINT IF EXISTS insurance_authorizations_status_check;
ALTER TABLE public.insurance_authorizations ADD CONSTRAINT insurance_authorizations_status_check CHECK (status IN
  ('rascunho','solicitada','ativa','parcial','vencendo','vencida','renovacao_em_andamento','encerrada','negada','cancelada'));
ALTER TABLE public.insurance_authorizations DROP CONSTRAINT IF EXISTS ia_positive_qty;
ALTER TABLE public.insurance_authorizations ADD CONSTRAINT ia_positive_qty
  CHECK (status IN ('rascunho','solicitada','negada') OR sessions_authorized > 0);

-- Senha da guia: o cliente não lê a coluna; "mostrar senha" é ServerFn auditada.
REVOKE SELECT ON public.insurance_authorizations FROM authenticated;
DO $$
DECLARE v_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ') INTO v_cols
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'insurance_authorizations' AND column_name <> 'password';
  EXECUTE format('GRANT SELECT (%s) ON public.insurance_authorizations TO authenticated', v_cols);
END $$;

-- Saldo: só sessão dentro da validade consome (UX52-T16-03); projeção de esgotamento.
-- (DROP + CREATE: as colunas novas entram no meio da view.)
DROP VIEW IF EXISTS public.insurance_authorization_balance;
CREATE VIEW public.insurance_authorization_balance
WITH (security_invoker = true) AS
SELECT ia.id                    AS authorization_id,
       ia.clinic_id,
       ia.patient_profile_id    AS patient_id,
       ia.specialty,
       ia.valid_from,
       ia.valid_until,
       ia.status,
       ia.renewal_of,
       ia.sessions_authorized,
       coalesce(u.done, 0)      AS sessions_done,
       coalesce(u.scheduled, 0) AS sessions_scheduled,
       ia.sessions_authorized - coalesce(u.done, 0) AS sessions_remaining,
       ia.sessions_authorized - coalesce(u.done, 0) - coalesce(u.scheduled, 0) AS remaining_after_scheduled,
       (ia.valid_until - current_date) AS days_to_expiry,
       pe.projected_exhaustion_date,
       CASE
         WHEN ia.status IN ('negada','cancelada','encerrada','rascunho','solicitada') THEN ia.status
         WHEN current_date > ia.valid_until THEN 'vencida'
         WHEN ia.sessions_authorized - coalesce(u.done, 0) <= 0 THEN 'esgotada'
         WHEN ia.valid_until - current_date <= 15
           OR ia.sessions_authorized - coalesce(u.done, 0) - coalesce(u.scheduled, 0) < 0 THEN 'atencao'
         ELSE 'normal'
       END AS situation
FROM public.insurance_authorizations ia
LEFT JOIN LATERAL (
  SELECT count(*) FILTER (WHERE s.status = 'realizada' AND s.session_date BETWEEN ia.valid_from AND ia.valid_until) AS done,
         count(*) FILTER (WHERE s.status = 'agendada' AND s.session_date >= current_date
                            AND s.session_date <= ia.valid_until) AS scheduled
  FROM public.clinic_sessions s
  WHERE s.insurance_authorization_id = ia.id
) u ON true
LEFT JOIN LATERAL (
  -- data da sessão agendada que consome a última unidade do saldo
  SELECT s.session_date AS projected_exhaustion_date
  FROM public.clinic_sessions s
  WHERE s.insurance_authorization_id = ia.id AND s.status = 'agendada' AND s.session_date >= current_date
  ORDER BY s.session_date, s.start_time
  OFFSET greatest(ia.sessions_authorized - coalesce(u.done, 0) - 1, 0) LIMIT 1
) pe ON ia.sessions_authorized - coalesce(u.done, 0) > 0
WHERE ia.deleted_at IS NULL;
REVOKE ALL ON public.insurance_authorization_balance FROM PUBLIC, anon;
GRANT SELECT ON public.insurance_authorization_balance TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.decrement_insurance_quota()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ids uuid[];
BEGIN
  v_ids := ARRAY[CASE WHEN TG_OP <> 'INSERT' THEN OLD.insurance_authorization_id END,
                 CASE WHEN TG_OP <> 'DELETE' THEN NEW.insurance_authorization_id END];
  UPDATE public.insurance_authorizations ia
     SET sessions_used = (SELECT count(*) FROM public.clinic_sessions s
                           WHERE s.insurance_authorization_id = ia.id AND s.status = 'realizada'
                             AND s.session_date BETWEEN ia.valid_from AND ia.valid_until),
         updated_at = now()
   WHERE ia.id = ANY (v_ids);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.decrement_insurance_quota() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_decrement_insurance_quota ON public.clinic_sessions;
CREATE TRIGGER trg_decrement_insurance_quota
  AFTER INSERT OR DELETE OR UPDATE OF status, insurance_authorization_id, session_date ON public.clinic_sessions
  FOR EACH ROW EXECUTE FUNCTION public.decrement_insurance_quota();

-- ── F2 · Registro: orientação para casa, visto do supervisor, comportamento ─
ALTER TABLE public.clinic_session_records
  ADD COLUMN IF NOT EXISTS home_guidance  text CHECK (home_guidance IS NULL OR length(home_guidance) <= 400),
  ADD COLUMN IF NOT EXISTS review_status  text NOT NULL DEFAULT 'nao_exigido'
                                          CHECK (review_status IN ('nao_exigido','aguardando','visto','devolvido')),
  ADD COLUMN IF NOT EXISTS reviewed_by    uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS reviewed_at    timestamptz,
  ADD COLUMN IF NOT EXISTS review_comment text CHECK (review_comment IS NULL OR length(review_comment) <= 500);
ALTER TABLE public.clinic_session_records DROP CONSTRAINT IF EXISTS csr_visibility_check;
ALTER TABLE public.clinic_session_records DROP CONSTRAINT IF EXISTS clinic_session_records_visibility_check;
ALTER TABLE public.clinic_session_records ADD CONSTRAINT clinic_session_records_visibility_check
  CHECK (visibility IN ('equipe','area'));

-- Assinado: só resumo/orientação publicados e o visto podem mudar.
CREATE OR REPLACE FUNCTION public.session_records_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_sess public.clinic_sessions%ROWTYPE;
  k text[] := ARRAY['family_summary_status','family_summary_published_at','family_summary_reviewed_by','updated_at',
                    'review_status','reviewed_by','reviewed_at','review_comment'];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'assinado' AND (to_jsonb(NEW) - k) IS DISTINCT FROM (to_jsonb(OLD) - k) THEN
      RAISE EXCEPTION 'Registro assinado não pode ser alterado; use retificação' USING ERRCODE = '42501';
    END IF;
    IF NEW.author_user_id IS DISTINCT FROM OLD.author_user_id OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
       OR NEW.clinic_id IS DISTINCT FROM OLD.clinic_id THEN
      RAISE EXCEPTION 'Autor, paciente e clínica do registro são imutáveis' USING ERRCODE = '42501';
    END IF;
    NEW.updated_at := now();
  END IF;
  IF NEW.session_id IS NOT NULL THEN
    SELECT * INTO v_sess FROM public.clinic_sessions WHERE id = NEW.session_id;
    IF v_sess.patient_id IS DISTINCT FROM NEW.patient_id THEN
      RAISE EXCEPTION 'Sessão não é deste paciente' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NEW.retifies_id IS NOT NULL AND TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM public.clinic_session_records r
                    WHERE r.id = NEW.retifies_id AND r.status = 'assinado' AND r.patient_id = NEW.patient_id) THEN
      RAISE EXCEPTION 'Só se retifica registro assinado do mesmo paciente' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.session_records_guard() FROM PUBLIC, anon, authenticated;

-- Versão vigente (sem retificação posterior) para telas e relatórios.
CREATE OR REPLACE VIEW public.clinic_session_records_current
WITH (security_invoker = true) AS
SELECT r.* FROM public.clinic_session_records r
WHERE NOT EXISTS (SELECT 1 FROM public.clinic_session_records n WHERE n.retifies_id = r.id);
REVOKE ALL ON public.clinic_session_records_current FROM PUBLIC, anon;
GRANT SELECT ON public.clinic_session_records_current TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.session_behavior_events (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_uuid        uuid UNIQUE,
  clinic_id          uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  record_id          uuid NOT NULL REFERENCES public.clinic_session_records(id) ON DELETE CASCADE,
  behavior           text NOT NULL CHECK (length(behavior) BETWEEN 2 AND 80),
  measure            text NOT NULL CHECK (measure IN ('frequencia','duracao')),
  value              numeric(8,2) NOT NULL CHECK (value >= 0),
  intensity          smallint CHECK (intensity IS NULL OR intensity BETWEEN 1 AND 5),
  abc                jsonb CHECK (abc IS NULL OR jsonb_typeof(abc) = 'object'),   -- {antecedente, comportamento, consequencia}
  physical_restraint boolean NOT NULL DEFAULT false,
  recorded_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sbe_record_idx ON public.session_behavior_events (record_id);
DROP TRIGGER IF EXISTS trg_same_clinic_record_id ON public.session_behavior_events;
CREATE TRIGGER trg_same_clinic_record_id BEFORE INSERT OR UPDATE OF record_id, clinic_id ON public.session_behavior_events
  FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference('record_id', 'clinic_session_records');
DROP TRIGGER IF EXISTS trg_record_children_guard ON public.session_behavior_events;
CREATE TRIGGER trg_record_children_guard BEFORE INSERT OR UPDATE OR DELETE ON public.session_behavior_events
  FOR EACH ROW EXECUTE FUNCTION public.session_record_children_guard();
ALTER TABLE public.session_behavior_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.session_behavior_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.session_behavior_events TO authenticated;
GRANT ALL ON public.session_behavior_events TO service_role;
CREATE POLICY sbe_select ON public.session_behavior_events
  FOR SELECT TO authenticated USING (can_read_session_record(record_id));
CREATE POLICY sbe_insert ON public.session_behavior_events
  FOR INSERT TO authenticated WITH CHECK (can_write_session_record(record_id));
CREATE POLICY sbe_update ON public.session_behavior_events
  FOR UPDATE TO authenticated USING (can_write_session_record(record_id)) WITH CHECK (can_write_session_record(record_id));
CREATE POLICY sbe_delete ON public.session_behavior_events
  FOR DELETE TO authenticated USING (can_write_session_record(record_id));

-- ── F2 · Conferência: mês conferido e regras V03, V04, V14, V18 ─────────────
ALTER TABLE public.clinic_check_runs
  ADD COLUMN IF NOT EXISTS closed_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;

CREATE OR REPLACE VIEW public.clinic_billing_check
WITH (security_invoker = true) AS
WITH base AS (
  SELECT s.id AS session_id, s.clinic_id, s.patient_id, s.session_date, s.start_time, s.status,
         s.specialty, s.location, s.actual_start, s.actual_end, s.insurance_authorization_id, s.therapist_user_id,
         p.payer_type, ia.valid_from, ia.valid_until, ia.password_valid_until, ia.status AS auth_status,
         ia.sessions_authorized, ia.specialty AS auth_specialty, ia.referral_id,
         mr.icd_codes, mr.valid_until AS referral_valid_until, mr.council_number AS referral_council,
         cov.card_number, cov.card_valid_until,
         m.council_number AS exec_council, m.council_state AS exec_state, m.role AS exec_role,
         CASE WHEN s.status = 'realizada' AND s.insurance_authorization_id IS NOT NULL THEN
           row_number() OVER (PARTITION BY s.insurance_authorization_id, (s.status = 'realizada')
                              ORDER BY s.session_date, s.start_time, s.id)
         END AS seq_in_auth,
         count(*) OVER (PARTITION BY s.patient_id, s.session_date, s.start_time, s.specialty,
                                     (s.status IN ('realizada'))) AS dup_count
  FROM public.clinic_sessions s
  JOIN public.patient_profiles p ON p.id = s.patient_id
  LEFT JOIN public.insurance_authorizations ia ON ia.id = s.insurance_authorization_id
  LEFT JOIN public.medical_referrals mr ON mr.id = ia.referral_id
  LEFT JOIN public.patient_coverages cov ON cov.patient_id = s.patient_id AND cov.is_primary AND cov.archived_at IS NULL
  LEFT JOIN public.clinic_members m ON m.clinic_id = s.clinic_id AND m.user_id = s.therapist_user_id
  WHERE p.payer_type IN ('convenio','liminar','misto')
    AND s.coverage_status <> 'particular'
    AND s.status <> 'agendada'
    AND public.has_clinic_role(s.clinic_id, ARRAY['coordinator','billing'])
)
SELECT session_id, clinic_id, patient_id, session_date, rule_id, severity, message FROM (
  SELECT b.*, 'V01' AS rule_id, 'bloqueia' AS severity, 'Carteirinha ausente ou vencida' AS message
    FROM base b WHERE b.payer_type <> 'liminar' AND (b.card_number IS NULL OR b.card_valid_until < b.session_date)
  UNION ALL
  SELECT b.*, 'V03', 'bloqueia', 'Autorização sem pedido médico com conselho e CID F84/6A02'
    FROM base b WHERE b.status = 'realizada' AND b.insurance_authorization_id IS NOT NULL
     AND (b.referral_id IS NULL OR b.referral_council IS NULL
          OR NOT EXISTS (SELECT 1 FROM unnest(b.icd_codes) x WHERE x LIKE 'F84%' OR x LIKE '6A02%'))
  UNION ALL
  SELECT b.*, 'V04', 'avisa', 'Pedido médico vencido na data da sessão'
    FROM base b WHERE b.referral_valid_until IS NOT NULL AND b.session_date > b.referral_valid_until
  UNION ALL
  SELECT b.*, 'V05', 'bloqueia', 'Sessão de convênio sem autorização vinculada'
    FROM base b WHERE b.status = 'realizada' AND b.insurance_authorization_id IS NULL
  UNION ALL
  SELECT b.*, 'V06', 'bloqueia', 'Data fora da validade da autorização ou da senha'
    FROM base b WHERE b.insurance_authorization_id IS NOT NULL
     AND (b.session_date NOT BETWEEN b.valid_from AND b.valid_until
          OR (b.password_valid_until IS NOT NULL AND b.session_date > b.password_valid_until))
  UNION ALL
  SELECT b.*, 'V07', 'bloqueia', 'Saldo da autorização excedido (não faturável)'
    FROM base b WHERE b.seq_in_auth > b.sessions_authorized
  UNION ALL
  SELECT b.*, 'V09', 'bloqueia', 'Autorização negada, cancelada ou encerrada'
    FROM base b WHERE b.auth_status IN ('negada','cancelada','encerrada')
  UNION ALL
  SELECT b.*, 'V10', 'bloqueia', 'Especialidade da sessão diferente da autorizada'
    FROM base b WHERE b.insurance_authorization_id IS NOT NULL AND b.auth_specialty IS NOT NULL
     AND b.specialty IS DISTINCT FROM b.auth_specialty
  UNION ALL
  SELECT b.*, 'V11', 'bloqueia', 'Sessão realizada sem evolução assinada ou sem horário real'
    FROM base b WHERE b.status = 'realizada'
     AND (b.actual_start IS NULL OR b.actual_end IS NULL OR NOT public.session_has_signed_record(b.session_id))
  UNION ALL
  SELECT b.*, 'V12', 'bloqueia', 'Presença sem assinatura do responsável'
    FROM base b WHERE b.status = 'realizada'
     AND NOT EXISTS (SELECT 1 FROM public.session_attendance_signatures sig WHERE sig.session_id = b.session_id)
  UNION ALL
  SELECT b.*, 'V14', 'bloqueia', 'Executante sem conselho e UF cadastrados'
    FROM base b WHERE b.status = 'realizada' AND b.exec_role NOT IN ('at')
     AND (b.exec_council IS NULL OR b.exec_state IS NULL)
  UNION ALL
  SELECT b.*, 'V18', 'bloqueia', 'Duplicidade: mesmo paciente, data, hora e especialidade'
    FROM base b WHERE b.status = 'realizada' AND b.dup_count > 1
  UNION ALL
  SELECT b.*, 'V20', 'avisa', 'Atendimento fora da clínica: conferir se o contrato cobre'
    FROM base b WHERE b.status = 'realizada' AND b.location IN ('domicilio','escola')
  UNION ALL
  SELECT b.*, 'V23', 'bloqueia', 'Falta ou cancelamento ligado à autorização: não incluir na guia'
    FROM base b WHERE b.status <> 'realizada' AND b.insurance_authorization_id IS NOT NULL
) r;
REVOKE ALL ON public.clinic_billing_check FROM PUBLIC, anon;
GRANT SELECT ON public.clinic_billing_check TO authenticated, service_role;
