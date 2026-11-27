-- ============================================================================
-- R3-51 · Fatia 2 · Registro de sessão (blocos comuns + extensões por área),
-- metas do paciente, coleta ABA por tentativa e alvo, escalas de dica,
-- presença assinada pelo responsável.
--
-- Fonte: doc 62 §3-4 (blocos e esquema), mesa/R2 Clínica §7.3 (núcleo
-- enxuto), doc 15 D1 (ABA por tentativa no escopo).
-- Regras: rascunho -> assinado; assinado não muda (só retificação, que é uma
-- linha nova com retifies_id e motivo); observação restrita em tabela própria
-- (só o autor lê; nunca vai a relatório nem IA); client_uuid para envio
-- idempotente da fila offline do AT.
-- Só TEAmo - Dev até aprovação (produção = nível C).
-- ============================================================================

-- ── 1. Escalas de dica (versionadas; escala usada não se edita) ─────────────
CREATE TABLE IF NOT EXISTS public.prompt_scales (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id  uuid REFERENCES public.clinics(id) ON DELETE RESTRICT,  -- NULL = padrão TEAmo
  area       text NOT NULL CHECK (area IN ('aba','fono','to','psicologia','fisioterapia','outra')),
  name       text NOT NULL CHECK (length(name) BETWEEN 2 AND 80),
  version    integer NOT NULL DEFAULT 1 CHECK (version > 0),
  levels     jsonb NOT NULL CHECK (jsonb_typeof(levels) = 'array' AND jsonb_array_length(levels) BETWEEN 2 AND 12),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (clinic_id, area, name, version)
);

-- ── 2. Metas do paciente (para ABA = programa) e alvos ABA ──────────────────
CREATE TABLE IF NOT EXISTS public.clinic_patient_goals (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id          uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  patient_id         uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  area               text NOT NULL CHECK (area IN ('aba','fono','to','psicologia','fisioterapia','outra')),
  title              text NOT NULL CHECK (length(title) BETWEEN 3 AND 200),
  domain             text CHECK (domain IS NULL OR length(domain) <= 80),
  procedure_type     text CHECK (procedure_type IS NULL OR procedure_type IN
      ('tentativa_discreta','ensino_naturalistico','analise_tarefa','registro_comportamento','atividade_dirigida','orientacao_parental','outro')),
  prompt_scale_id    uuid REFERENCES public.prompt_scales(id),
  prompt_hierarchy   text CHECK (prompt_hierarchy IS NULL OR prompt_hierarchy IN ('mais_para_menos','menos_para_mais')),
  -- {"tipo":"percentual","valor":80,"sessoes_consecutivas":3}
  mastery_criterion  jsonb CHECK (mastery_criterion IS NULL OR jsonb_typeof(mastery_criterion) = 'object'),
  status             text NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa','pausada','dominada','encerrada')),
  shared_with_family boolean NOT NULL DEFAULT false,
  created_by         uuid REFERENCES auth.users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  archived_at        timestamptz
);
CREATE INDEX IF NOT EXISTS cpg_patient_idx ON public.clinic_patient_goals (patient_id, area) WHERE archived_at IS NULL;

CREATE TABLE IF NOT EXISTS public.aba_targets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id    uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  goal_id      uuid NOT NULL REFERENCES public.clinic_patient_goals(id) ON DELETE RESTRICT,
  patient_id   uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  description  text NOT NULL CHECK (length(description) BETWEEN 1 AND 200),
  phase        text NOT NULL DEFAULT 'linha_base'
               CHECK (phase IN ('linha_base','ensino','manutencao','generalizacao','dominado')),
  introduced_on date NOT NULL DEFAULT current_date,
  mastered_on  date,
  sort_order   smallint NOT NULL DEFAULT 0,
  created_by   uuid REFERENCES auth.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  archived_at  timestamptz
);
CREATE INDEX IF NOT EXISTS aba_targets_goal_idx ON public.aba_targets (goal_id) WHERE archived_at IS NULL;

-- ── 3. Registro de sessão ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.clinic_session_records (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_uuid       uuid UNIQUE,                       -- idempotência do envio offline
  clinic_id         uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  session_id        uuid REFERENCES public.clinic_sessions(id) ON DELETE RESTRICT,
  patient_id        uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  author_user_id    uuid NOT NULL REFERENCES auth.users(id),
  area              text NOT NULL CHECK (area IN ('aba','fono','to','psicologia','fisioterapia','outra')),
  template_key      text NOT NULL DEFAULT 'nucleo_v1' CHECK (length(template_key) <= 60),
  template_version  integer NOT NULL DEFAULT 1,
  started_at        timestamptz,
  ended_at          timestamptz,
  -- blocos comuns (doc 62 §3.2): procedimento, estado_do_dia, proximos_passos
  common            jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(common) = 'object'),
  -- extensões por área (doc 62 §3.3): ABA reforçadores/ABC; fono CAA; TO dieta sensorial; psico técnica
  area_data         jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(area_data) = 'object'),
  team_note         text CHECK (team_note IS NULL OR length(team_note) <= 3000),
  visibility        text NOT NULL DEFAULT 'equipe' CHECK (visibility IN ('equipe','area')),
  family_summary    text CHECK (family_summary IS NULL OR length(family_summary) <= 400),
  family_summary_status text NOT NULL DEFAULT 'nenhum'
                    CHECK (family_summary_status IN ('nenhum','rascunho','publicado')),
  family_summary_ai boolean NOT NULL DEFAULT false,
  family_summary_reviewed_by uuid REFERENCES auth.users(id),
  family_summary_published_at timestamptz,
  status            text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','assinado')),
  signed_at         timestamptz,
  retifies_id       uuid REFERENCES public.clinic_session_records(id) ON DELETE RESTRICT,
  retification_reason text CHECK (retification_reason IS NULL OR length(retification_reason) BETWEEN 5 AND 500),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_at IS NULL OR started_at IS NULL OR ended_at > started_at),
  CHECK ((status = 'assinado') = (signed_at IS NOT NULL)),
  CHECK (retifies_id IS NULL OR retification_reason IS NOT NULL),
  CHECK (family_summary_status <> 'publicado' OR (status = 'assinado' AND family_summary IS NOT NULL)),
  CHECK (NOT family_summary_ai OR family_summary_status <> 'publicado' OR family_summary_reviewed_by IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS csr_patient_idx ON public.clinic_session_records (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS csr_session_idx ON public.clinic_session_records (session_id);
CREATE INDEX IF NOT EXISTS csr_author_idx ON public.clinic_session_records (author_user_id, status);
-- Uma retificação por versão.
CREATE UNIQUE INDEX IF NOT EXISTS csr_retifies_uq ON public.clinic_session_records (retifies_id) WHERE retifies_id IS NOT NULL;

-- Observação restrita: tabela própria, só o autor (doc 62 §3.2).
CREATE TABLE IF NOT EXISTS public.clinic_session_restricted_notes (
  record_id      uuid PRIMARY KEY REFERENCES public.clinic_session_records(id) ON DELETE RESTRICT,
  clinic_id      uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  author_user_id uuid NOT NULL REFERENCES auth.users(id),
  note           text NOT NULL CHECK (length(note) <= 3000),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Resultado por meta na sessão (todas as áreas; ABA resume as tentativas).
CREATE TABLE IF NOT EXISTS public.session_goal_results (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id     uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  record_id     uuid NOT NULL REFERENCES public.clinic_session_records(id) ON DELETE CASCADE,
  goal_id       uuid NOT NULL REFERENCES public.clinic_patient_goals(id) ON DELETE RESTRICT,
  target_id     uuid REFERENCES public.aba_targets(id) ON DELETE RESTRICT,
  session_status text NOT NULL CHECK (session_status IN ('atingiu','parcial','nao_atingiu','nao_trabalhada')),
  prompt_level  text CHECK (prompt_level IS NULL OR length(prompt_level) <= 40),
  correct       smallint CHECK (correct IS NULL OR correct >= 0),
  total         smallint CHECK (total IS NULL OR total BETWEEN 0 AND 200),
  percent       numeric(5,2) GENERATED ALWAYS AS
                  (CASE WHEN total > 0 THEN round(100.0 * correct / total, 2) END) STORED,
  note          text CHECK (note IS NULL OR length(note) <= 500),
  CHECK (correct IS NULL OR total IS NULL OR correct <= total)
);
CREATE UNIQUE INDEX IF NOT EXISTS sgr_unique ON public.session_goal_results
  (record_id, goal_id, coalesce(target_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Coleta ABA por tentativa e alvo.
CREATE TABLE IF NOT EXISTS public.aba_trials (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_uuid  uuid UNIQUE,
  clinic_id    uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  record_id    uuid NOT NULL REFERENCES public.clinic_session_records(id) ON DELETE CASCADE,
  target_id    uuid NOT NULL REFERENCES public.aba_targets(id) ON DELETE RESTRICT,
  trial_index  smallint NOT NULL CHECK (trial_index BETWEEN 1 AND 100),
  response     text NOT NULL CHECK (response IN ('correta','incorreta','sem_resposta')),
  prompt_level text CHECK (prompt_level IS NULL OR length(prompt_level) <= 40),
  recorded_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (record_id, target_id, trial_index)
);
CREATE INDEX IF NOT EXISTS aba_trials_target_idx ON public.aba_trials (target_id, recorded_at);

-- Presença assinada pelo responsável (convênio exige; doc 62 qa-presenca-assinatura).
CREATE TABLE IF NOT EXISTS public.session_attendance_signatures (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id           uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  session_id          uuid NOT NULL REFERENCES public.clinic_sessions(id) ON DELETE RESTRICT,
  method              text NOT NULL CHECK (method IN ('toque','otp','papel_digitalizado','app_familia')),
  signer_name         text NOT NULL CHECK (length(signer_name) BETWEEN 2 AND 160),
  signer_relationship text NOT NULL CHECK (length(signer_relationship) BETWEEN 2 AND 40),
  signer_user_id      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  signed_at           timestamptz NOT NULL DEFAULT clock_timestamp(),
  ip_hash             text CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{16}$'),
  collected_by        uuid REFERENCES auth.users(id),
  storage_path        text CHECK (storage_path IS NULL OR length(storage_path) <= 300)
);
CREATE UNIQUE INDEX IF NOT EXISTS sas_session_uq ON public.session_attendance_signatures (session_id);

-- ── 4. Regras de integridade do registro ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.session_records_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_sess public.clinic_sessions%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'assinado' THEN
      -- assinado só aceita publicar/despublicar o resumo para a família
      IF (to_jsonb(NEW) - ARRAY['family_summary_status','family_summary_published_at','family_summary_reviewed_by','updated_at'])
         IS DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['family_summary_status','family_summary_published_at','family_summary_reviewed_by','updated_at']) THEN
        RAISE EXCEPTION 'Registro assinado não pode ser alterado; use retificação' USING ERRCODE = '42501';
      END IF;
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
DROP TRIGGER IF EXISTS trg_session_records_guard ON public.clinic_session_records;
CREATE TRIGGER trg_session_records_guard BEFORE INSERT OR UPDATE ON public.clinic_session_records
  FOR EACH ROW EXECUTE FUNCTION public.session_records_guard();

-- Filhos (tentativas, resultados, nota restrita) só mudam com o registro em rascunho.
CREATE OR REPLACE FUNCTION public.session_record_children_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_status text; v_rec uuid;
BEGIN
  v_rec := CASE WHEN TG_OP = 'DELETE' THEN OLD.record_id ELSE NEW.record_id END;
  SELECT status INTO v_status FROM public.clinic_session_records WHERE id = v_rec;
  IF v_status = 'assinado' AND pg_trigger_depth() = 1 THEN
    RAISE EXCEPTION 'Registro assinado: % não pode ser alterado', TG_TABLE_NAME USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION public.session_record_children_guard() FROM PUBLIC, anon, authenticated;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['aba_trials','session_goal_results','clinic_session_restricted_notes'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_record_children_guard ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_record_children_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I '
                   'FOR EACH ROW EXECUTE FUNCTION public.session_record_children_guard()', t);
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS trg_append_only ON public.session_attendance_signatures;
CREATE TRIGGER trg_append_only BEFORE UPDATE OR DELETE ON public.session_attendance_signatures
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();

-- Escala usada não se edita.
DROP TRIGGER IF EXISTS trg_append_only ON public.prompt_scales;
CREATE TRIGGER trg_append_only BEFORE UPDATE OR DELETE ON public.prompt_scales
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();

-- Resumo ABA calculado no servidor a partir das tentativas (chamado ao assinar).
CREATE OR REPLACE FUNCTION public.summarize_aba_trials(p_record_id uuid)
RETURNS TABLE (target_id uuid, correct integer, total integer, percent numeric, predominant_prompt text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT t.target_id,
         count(*) FILTER (WHERE t.response = 'correta')::int,
         count(*)::int,
         round(100.0 * count(*) FILTER (WHERE t.response = 'correta') / nullif(count(*), 0), 2),
         mode() WITHIN GROUP (ORDER BY t.prompt_level)
  FROM public.aba_trials t WHERE t.record_id = p_record_id
  GROUP BY t.target_id
$$;
REVOKE ALL ON FUNCTION public.summarize_aba_trials(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.summarize_aba_trials(uuid) TO authenticated, service_role;

-- ── 5. Mesma clínica ────────────────────────────────────────────────────────
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('clinic_patient_goals',            'patient_id',      'patient_profiles'),
      ('aba_targets',                     'goal_id',         'clinic_patient_goals'),
      ('aba_targets',                     'patient_id',      'patient_profiles'),
      ('clinic_session_records',          'patient_id',      'patient_profiles'),
      ('clinic_session_records',          'session_id',      'clinic_sessions'),
      ('clinic_session_records',          'retifies_id',     'clinic_session_records'),
      ('clinic_session_restricted_notes', 'record_id',       'clinic_session_records'),
      ('session_goal_results',            'record_id',       'clinic_session_records'),
      ('session_goal_results',            'goal_id',         'clinic_patient_goals'),
      ('session_goal_results',            'target_id',       'aba_targets'),
      ('aba_trials',                      'record_id',       'clinic_session_records'),
      ('aba_trials',                      'target_id',       'aba_targets'),
      ('session_attendance_signatures',   'session_id',      'clinic_sessions')) AS t(tbl, col, ref)
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trg_same_clinic_' || r.col, r.tbl);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I, clinic_id ON public.%I '
                   'FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference(%L, %L)',
                   'trg_same_clinic_' || r.col, r.col, r.tbl, r.col, r.ref);
  END LOOP;
END $$;

-- ── 6. Helpers e RLS ────────────────────────────────────────────────────────
-- Lê o registro: o autor (inclusive rascunho); depois de assinado, a
-- coordenação e a equipe do paciente (visibilidade
-- 'equipe', ou 'area' quando a especialidade do membro é a área do registro).
CREATE OR REPLACE FUNCTION public.can_read_session_record(p_record_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinic_session_records r
    WHERE r.id = p_record_id
      AND public.is_clinic_member(r.clinic_id)
      AND (r.author_user_id = auth.uid()
           OR (r.status = 'assinado' AND public.has_clinic_role(r.clinic_id, ARRAY['coordinator']))
           OR (r.status = 'assinado' AND EXISTS (
                 SELECT 1 FROM public.patient_care_team t
                 WHERE t.patient_id = r.patient_id AND t.member_user_id = auth.uid()
                   AND t.starts_on <= current_date AND (t.ends_on IS NULL OR t.ends_on >= current_date)
                   AND (r.visibility = 'equipe' OR t.specialty = r.area)))))
$$;
-- Escreve no registro (rascunho): o autor, sendo da equipe do paciente.
CREATE OR REPLACE FUNCTION public.can_write_session_record(p_record_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinic_session_records r
    WHERE r.id = p_record_id AND r.author_user_id = auth.uid() AND r.status = 'rascunho'
      AND public.is_patient_care_member(r.patient_id))
$$;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.can_read_session_record(uuid)','public.can_write_session_record(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

ALTER TABLE public.prompt_scales                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_patient_goals            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aba_targets                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_session_records          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_session_restricted_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_goal_results            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aba_trials                      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_attendance_signatures   ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.prompt_scales, public.clinic_patient_goals, public.aba_targets,
  public.clinic_session_records, public.clinic_session_restricted_notes, public.session_goal_results,
  public.aba_trials, public.session_attendance_signatures FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.prompt_scales, public.clinic_patient_goals, public.aba_targets,
  public.clinic_session_records, public.clinic_session_restricted_notes, public.session_goal_results,
  public.aba_trials, public.session_attendance_signatures TO service_role;

-- Escalas: leitura por membros (padrão global ou da clínica); criação pela coordenação.
GRANT SELECT, INSERT ON public.prompt_scales TO authenticated;
CREATE POLICY prompt_scales_select ON public.prompt_scales
  FOR SELECT TO authenticated USING (clinic_id IS NULL OR is_clinic_member(clinic_id));
CREATE POLICY prompt_scales_insert ON public.prompt_scales
  FOR INSERT TO authenticated WITH CHECK (clinic_id IS NOT NULL AND has_clinic_role(clinic_id, ARRAY['coordinator','supervisor']));

-- Metas e alvos: lê quem lê o clínico do paciente; escreve coordenação/supervisor/terapeuta da equipe.
GRANT SELECT, INSERT, UPDATE ON public.clinic_patient_goals, public.aba_targets TO authenticated;
CREATE POLICY cpg_select ON public.clinic_patient_goals
  FOR SELECT TO authenticated USING (can_read_patient_clinical(patient_id));
CREATE POLICY cpg_write ON public.clinic_patient_goals
  FOR INSERT TO authenticated WITH CHECK (
    has_clinic_role(clinic_id, ARRAY['coordinator'])
    OR (has_clinic_role(clinic_id, ARRAY['supervisor','therapist']) AND is_patient_care_member(patient_id)));
CREATE POLICY cpg_update ON public.clinic_patient_goals
  FOR UPDATE TO authenticated USING (
    has_clinic_role(clinic_id, ARRAY['coordinator'])
    OR (has_clinic_role(clinic_id, ARRAY['supervisor','therapist']) AND is_patient_care_member(patient_id)))
  WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','supervisor','therapist']));
CREATE POLICY aba_targets_select ON public.aba_targets
  FOR SELECT TO authenticated USING (can_read_patient_clinical(patient_id));
CREATE POLICY aba_targets_write ON public.aba_targets
  FOR INSERT TO authenticated WITH CHECK (
    has_clinic_role(clinic_id, ARRAY['coordinator'])
    OR (has_clinic_role(clinic_id, ARRAY['supervisor','therapist']) AND is_patient_care_member(patient_id)));
CREATE POLICY aba_targets_update ON public.aba_targets
  FOR UPDATE TO authenticated USING (
    has_clinic_role(clinic_id, ARRAY['coordinator'])
    OR (has_clinic_role(clinic_id, ARRAY['supervisor','therapist']) AND is_patient_care_member(patient_id)))
  WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','supervisor','therapist']));

-- Registro: insert/update pelo autor da equipe (permite a fila offline gravar
-- direto com o token do AT); leitura conforme can_read_session_record.
-- Sem DELETE (prontuário). Assinar/publicar resumo passam pela ServerFn.
GRANT SELECT, INSERT, UPDATE ON public.clinic_session_records TO authenticated;
CREATE POLICY csr_select ON public.clinic_session_records
  FOR SELECT TO authenticated USING (can_read_session_record(id));
CREATE POLICY csr_insert ON public.clinic_session_records
  FOR INSERT TO authenticated WITH CHECK (
    author_user_id = auth.uid() AND status = 'rascunho' AND is_patient_care_member(patient_id));
CREATE POLICY csr_update ON public.clinic_session_records
  FOR UPDATE TO authenticated USING (author_user_id = auth.uid() AND status = 'rascunho')
  WITH CHECK (author_user_id = auth.uid() AND status = 'rascunho');

GRANT SELECT, INSERT, UPDATE ON public.clinic_session_restricted_notes TO authenticated;
CREATE POLICY csrn_author_only ON public.clinic_session_restricted_notes
  FOR ALL TO authenticated USING (author_user_id = auth.uid())
  WITH CHECK (author_user_id = auth.uid() AND can_write_session_record(record_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.aba_trials, public.session_goal_results TO authenticated;
CREATE POLICY aba_trials_select ON public.aba_trials
  FOR SELECT TO authenticated USING (can_read_session_record(record_id));
CREATE POLICY aba_trials_write ON public.aba_trials
  FOR INSERT TO authenticated WITH CHECK (can_write_session_record(record_id));
CREATE POLICY aba_trials_update ON public.aba_trials
  FOR UPDATE TO authenticated USING (can_write_session_record(record_id)) WITH CHECK (can_write_session_record(record_id));
CREATE POLICY aba_trials_delete ON public.aba_trials
  FOR DELETE TO authenticated USING (can_write_session_record(record_id));
CREATE POLICY sgr_select ON public.session_goal_results
  FOR SELECT TO authenticated USING (can_read_session_record(record_id));
CREATE POLICY sgr_write ON public.session_goal_results
  FOR INSERT TO authenticated WITH CHECK (can_write_session_record(record_id));
CREATE POLICY sgr_update ON public.session_goal_results
  FOR UPDATE TO authenticated USING (can_write_session_record(record_id)) WITH CHECK (can_write_session_record(record_id));
CREATE POLICY sgr_delete ON public.session_goal_results
  FOR DELETE TO authenticated USING (can_write_session_record(record_id));

-- Assinatura de presença: lê quem lê a agenda da sessão; grava só ServerFn.
GRANT SELECT ON public.session_attendance_signatures TO authenticated;
CREATE POLICY sas_select ON public.session_attendance_signatures
  FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.clinic_sessions s WHERE s.id = session_id));
