-- ============================================================================
-- R4-D2 · Ajustes do convênio pedidos pela revisão de negócio
-- (patches/R4/REVISAO-CONVENIOS.md, P1-1 a P1-4 e §3.1/§3.2)
--
--  1. "Particular" sai da senha e não ocupa vaga: as views ignoram a sessão
--     particular no saldo, na posição e na projeção; o registro desliga a
--     sessão da senha. Particular é recusado quando o plano cobre a sessão.
--  2. A projeção do agendamento conta realizadas + agendadas (a view já tem
--     remaining_after_scheduled; aqui ela passa a ignorar as particulares).
--  4. Aceite do particular em tabela própria, append-only:
--     quem aceitou (só o responsável FINANCEIRO cadastrado), quando, canal,
--     quem registrou e motivo. O aceite vem antes da sessão.
--     Uma sessão só vira 'particular' por public.record_private_session_agreement.
--
-- A renovação (item 3) e a senha (item 5) são do app; a coluna password já
-- não é legível por authenticated (20261127100600). Só TEAmo - Dev.
-- ============================================================================

-- ── 1. Tabela do aceite do particular ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.session_private_agreements (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id         uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  session_id        uuid NOT NULL REFERENCES public.clinic_sessions(id) ON DELETE RESTRICT,
  patient_id        uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  guardian_id       uuid NOT NULL REFERENCES public.patient_guardians(id) ON DELETE RESTRICT,
  agreed_at         timestamptz NOT NULL,
  agreement_channel text NOT NULL
    CHECK (agreement_channel IN ('presencial_assinado','app_familia','mensagem_escrita','telefone')),
  -- A15: sem valor em reais na fatia 1; guarda a referência ao preço informado.
  price_reference   text NOT NULL DEFAULT 'tabela particular vigente da clínica, informada ao responsável'
    CHECK (length(price_reference) BETWEEN 3 AND 200),
  reason            text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
  computed_coverage text NOT NULL
    CHECK (computed_coverage IN ('sem_autorizacao','fora_da_validade','acima_do_autorizado','senha_nao_liberada')),
  recorded_by       uuid NOT NULL REFERENCES auth.users(id),
  recorded_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT spa_agreed_not_after_record CHECK (agreed_at <= recorded_at)
);
CREATE INDEX IF NOT EXISTS spa_session_idx ON public.session_private_agreements (session_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS spa_clinic_idx  ON public.session_private_agreements (clinic_id, recorded_at DESC);

-- RLS antes do 1º INSERT. Leitura: coordenação, recepção e faturamento da clínica.
-- Escrita: só pela função SECURITY DEFINER (service_role). Ninguém altera nem apaga.
ALTER TABLE public.session_private_agreements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.session_private_agreements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.session_private_agreements TO authenticated;
GRANT SELECT ON public.session_private_agreements TO service_role;
DROP POLICY IF EXISTS spa_select ON public.session_private_agreements;
CREATE POLICY spa_select ON public.session_private_agreements
  FOR SELECT TO authenticated
  USING (public.has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']));

CREATE OR REPLACE FUNCTION public.session_private_agreements_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'O aceite do particular não pode ser alterado nem apagado.' USING ERRCODE = '42501';
END $$;
REVOKE ALL ON FUNCTION public.session_private_agreements_append_only() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_spa_append_only ON public.session_private_agreements;
CREATE TRIGGER trg_spa_append_only BEFORE UPDATE OR DELETE ON public.session_private_agreements
  FOR EACH ROW EXECUTE FUNCTION public.session_private_agreements_append_only();
DROP TRIGGER IF EXISTS trg_spa_no_truncate ON public.session_private_agreements;
CREATE TRIGGER trg_spa_no_truncate BEFORE TRUNCATE ON public.session_private_agreements
  FOR EACH STATEMENT EXECUTE FUNCTION public.session_private_agreements_append_only();

COMMENT ON TABLE public.session_private_agreements IS
  'R4-D2: aceite do particular (append-only). Quem aceitou = responsável financeiro cadastrado; '
  'recorded_by = recepção/coordenação. Grava-se só por record_private_session_agreement().';

-- ── 2. Views: a sessão particular não ocupa vaga da senha ───────────────────
DROP VIEW IF EXISTS public.v_authorization_balance;
DROP VIEW IF EXISTS public.v_session_coverage;

CREATE VIEW public.v_session_coverage
WITH (security_invoker = true) AS
WITH linked AS (
  SELECT s.id            AS session_id,
         s.clinic_id,
         s.patient_id,
         s.specialty,
         s.session_date,
         s.start_time,
         s.status,
         s.coverage_status,
         s.insurance_authorization_id AS authorization_id,
         ia.sessions_authorized,
         ia.valid_from,
         ia.valid_until,
         (ia.id IS NOT NULL AND s.session_date BETWEEN ia.valid_from AND ia.valid_until) AS in_validity,
         -- D2 (P1-1): particular nunca consome a senha, mesmo se ainda estiver ligada.
         (ia.id IS NOT NULL AND s.session_date BETWEEN ia.valid_from AND ia.valid_until
            AND s.coverage_status <> 'particular') AS counts
    FROM public.clinic_sessions s
    LEFT JOIN public.insurance_authorizations ia
      ON ia.id = s.insurance_authorization_id AND ia.deleted_at IS NULL
), ranked AS (
  SELECT l.*,
         CASE WHEN l.counts AND l.status = 'realizada' THEN
           row_number() OVER (PARTITION BY l.authorization_id, (l.counts AND l.status = 'realizada')
                              ORDER BY l.session_date, l.start_time, l.session_id) END AS done_rank,
         CASE WHEN l.counts AND l.status = 'agendada' THEN
           row_number() OVER (PARTITION BY l.authorization_id, (l.counts AND l.status = 'agendada')
                              ORDER BY l.session_date, l.start_time, l.session_id) END AS sched_rank,
         count(*) FILTER (WHERE l.counts AND l.status = 'realizada')
           OVER (PARTITION BY l.authorization_id) AS done_total
    FROM linked l
)
SELECT r.session_id,
       r.clinic_id,
       r.patient_id,
       r.specialty,
       r.session_date,
       r.status,
       CASE WHEN r.coverage_status = 'particular' THEN NULL ELSE r.authorization_id END AS authorization_id,
       r.sessions_authorized,
       CASE WHEN r.coverage_status = 'particular' THEN NULL
            WHEN r.status = 'realizada' THEN r.done_rank::int
            WHEN r.status = 'agendada'  THEN (r.done_total + r.sched_rank)::int END AS position_in_authorization,
       CASE
         WHEN r.status NOT IN ('realizada','agendada')            THEN 'nao_se_aplica'
         WHEN r.coverage_status = 'particular'                    THEN 'particular'
         WHEN r.authorization_id IS NULL                          THEN 'sem_autorizacao'      -- V05
         WHEN NOT r.in_validity                                   THEN 'fora_da_validade'     -- V06
         WHEN r.status = 'realizada' AND r.done_rank > r.sessions_authorized
                                                                  THEN 'acima_do_autorizado'  -- V07
         WHEN r.status = 'agendada'  AND r.done_total + r.sched_rank > r.sessions_authorized
                                                                  THEN 'acima_do_autorizado'  -- V07 (projeção)
         ELSE 'coberta'
       END AS coverage,
       (r.status = 'realizada' AND r.counts AND r.done_rank <= r.sessions_authorized) AS billable,
       r.coverage_status AS coverage_decision
  FROM ranked r;

CREATE VIEW public.v_authorization_balance
WITH (security_invoker = true) AS
SELECT ia.id                  AS authorization_id,
       ia.clinic_id,
       ia.patient_profile_id  AS patient_id,
       ia.specialty,
       ia.insurance_plan,
       ia.valid_from,
       ia.valid_until,
       ia.status,
       ia.renewal_of,
       nxt.id                 AS renewed_by,
       ia.sessions_authorized,
       coalesce(u.done, 0)                                         AS sessions_done,
       greatest(ia.sessions_authorized - coalesce(u.done, 0), 0)   AS sessions_remaining,
       greatest(coalesce(u.done, 0) - ia.sessions_authorized, 0)   AS sessions_over,
       coalesce(u.scheduled, 0)                                    AS sessions_scheduled,
       ia.sessions_authorized - coalesce(u.done, 0) - coalesce(u.scheduled, 0) AS remaining_after_scheduled,
       coalesce(u.scheduled_14d, 0)                                AS sessions_scheduled_14d,
       (ia.valid_until - public.clinic_today())                    AS days_to_expiry,
       (ia.sessions_used IS DISTINCT FROM coalesce(u.done_any, 0)) AS legacy_divergent,
       CASE
         WHEN ia.status IN ('negada','cancelada','encerrada','solicitada') THEN ia.status
         WHEN public.clinic_today() > ia.valid_until                       THEN 'vencida'
         WHEN ia.sessions_authorized - coalesce(u.done, 0) <= 0            THEN 'esgotada'
         WHEN ia.valid_until - public.clinic_today() <= 15
           OR ia.sessions_authorized - coalesce(u.done, 0) - coalesce(u.scheduled, 0) < 0 THEN 'atencao'
         ELSE 'normal'
       END AS situation
  FROM public.insurance_authorizations ia
  LEFT JOIN LATERAL (
    SELECT (count(*) FILTER (WHERE s.status = 'realizada' AND s.coverage_status <> 'particular'
                              AND s.session_date BETWEEN ia.valid_from AND ia.valid_until))::int AS done,
           (count(*) FILTER (WHERE s.status = 'realizada'))::int                                AS done_any,
           (count(*) FILTER (WHERE s.status = 'agendada' AND s.coverage_status <> 'particular'
                              AND s.session_date >= greatest(public.clinic_today(), ia.valid_from)
                              AND s.session_date <= ia.valid_until))::int                  AS scheduled,
           (count(*) FILTER (WHERE s.status = 'agendada' AND s.coverage_status <> 'particular'
                              AND s.session_date BETWEEN greatest(public.clinic_today(), ia.valid_from)
                                                     AND public.clinic_today() + 14
                              AND s.session_date <= ia.valid_until))::int                  AS scheduled_14d
      FROM public.clinic_sessions s
     WHERE s.insurance_authorization_id = ia.id
  ) u ON true
  LEFT JOIN LATERAL (
    SELECT n.id FROM public.insurance_authorizations n
     WHERE n.renewal_of = ia.id AND n.deleted_at IS NULL
     ORDER BY n.created_at DESC LIMIT 1
  ) nxt ON true
 WHERE ia.deleted_at IS NULL;

REVOKE ALL ON public.v_session_coverage, public.v_authorization_balance FROM PUBLIC, anon;
GRANT SELECT ON public.v_session_coverage, public.v_authorization_balance TO authenticated, service_role;
COMMENT ON VIEW public.v_authorization_balance IS
  'R4-D/D2: saldo por senha calculado pelas sessões realizadas dentro da validade (particular não conta). '
  'remaining_after_scheduled = autorizadas - realizadas - agendadas futuras: base do aviso ao agendar.';
COMMENT ON VIEW public.v_session_coverage IS
  'R4-D/D2: situação de cada sessão frente à senha (V05, V06, V07, particular). billable=false = não faturável.';

-- ── 3. O plano cobre esta sessão? (cobertura calculada, sem a decisão) ──────
-- 'coberta' quando a senha ligada cobre, ou, sem senha ligada, quando existe
-- senha liberada da mesma criança e terapia, válida na data e com vaga
-- (autorizadas - realizadas - agendadas futuras > 0).
CREATE OR REPLACE FUNCTION public.session_plan_coverage(p_session_id uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  s record;
  v text;
  v_any boolean;
BEGIN
  SELECT id, clinic_id, patient_id, specialty, session_date, status, coverage_status,
         insurance_authorization_id
    INTO s FROM public.clinic_sessions WHERE id = p_session_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF s.insurance_authorization_id IS NOT NULL AND s.coverage_status <> 'particular' THEN
    SELECT c.coverage INTO v
      FROM public.v_session_coverage c
      JOIN public.insurance_authorizations ia ON ia.id = s.insurance_authorization_id
     WHERE c.session_id = s.id AND ia.status NOT IN ('negada','cancelada','solicitada');
    IF v = 'coberta' THEN RETURN v; END IF;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.v_authorization_balance b
     WHERE b.clinic_id = s.clinic_id AND b.patient_id = s.patient_id
       AND (s.specialty IS NULL OR b.specialty IS NULL OR b.specialty = s.specialty)
       AND b.status IN ('ativa','vencendo','renovacao_em_andamento','parcial')
       AND s.session_date BETWEEN b.valid_from AND b.valid_until
       AND b.remaining_after_scheduled
           + CASE WHEN s.insurance_authorization_id = b.authorization_id AND s.status = 'agendada'
                       AND s.coverage_status <> 'particular'
                       AND s.session_date >= public.clinic_today() THEN 1 ELSE 0 END > 0
  ) INTO v_any;
  IF v_any THEN RETURN 'coberta'; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.v_authorization_balance b
     WHERE b.clinic_id = s.clinic_id AND b.patient_id = s.patient_id
       AND (s.specialty IS NULL OR b.specialty IS NULL OR b.specialty = s.specialty)
       AND b.status IN ('ativa','vencendo','renovacao_em_andamento','parcial')
       AND s.session_date BETWEEN b.valid_from AND b.valid_until
  ) INTO v_any;
  IF v_any THEN RETURN 'acima_do_autorizado'; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.insurance_authorizations ia
     WHERE ia.clinic_id = s.clinic_id AND ia.patient_profile_id = s.patient_id AND ia.deleted_at IS NULL
       AND (s.specialty IS NULL OR ia.specialty IS NULL OR ia.specialty = s.specialty)
  ) INTO v_any;
  RETURN CASE WHEN v_any THEN 'fora_da_validade' ELSE 'sem_autorizacao' END;
END $$;
REVOKE ALL ON FUNCTION public.session_plan_coverage(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.session_plan_coverage(uuid) TO service_role;

-- ── 4. Registrar o aceite do particular (único caminho) ─────────────────────
-- Erros com códigos estáveis em MESSAGE (o app traduz; nada cru vai à tela):
--   d2_papel, d2_motivo, d2_aceite_futuro, d2_sessao, d2_sessao_nao_agendada,
--   d2_responsavel, d2_aceite_depois_da_sessao, d2_plano_cobre
CREATE OR REPLACE FUNCTION public.record_private_session_agreement(
  p_clinic_id   uuid,
  p_session_ids uuid[],
  p_guardian_id uuid,
  p_agreed_at   timestamptz,
  p_channel     text,
  p_reason      text,
  p_recorded_by uuid,
  p_price_reference text DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  sid uuid;
  s record;
  g record;
  v_cov text;
  v_start timestamptz;
  n int := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.clinic_members m
     WHERE m.clinic_id = p_clinic_id AND m.user_id = p_recorded_by
       AND m.joined_at IS NOT NULL AND m.archived_at IS NULL
       AND m.role IN ('coordinator','receptionist')
  ) THEN
    RAISE EXCEPTION 'd2_papel' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'd2_motivo' USING ERRCODE = '22023';
  END IF;
  IF p_agreed_at IS NULL OR p_agreed_at > now() THEN
    RAISE EXCEPTION 'd2_aceite_futuro' USING ERRCODE = '22023';
  END IF;
  IF p_session_ids IS NULL OR cardinality(p_session_ids) = 0 OR cardinality(p_session_ids) > 60 THEN
    RAISE EXCEPTION 'd2_sessao' USING ERRCODE = '22023';
  END IF;

  FOREACH sid IN ARRAY p_session_ids LOOP
    SELECT id, clinic_id, patient_id, session_date, start_time, status
      INTO s FROM public.clinic_sessions WHERE id = sid AND clinic_id = p_clinic_id FOR UPDATE;
    IF NOT FOUND OR s.patient_id IS NULL THEN
      RAISE EXCEPTION 'd2_sessao' USING ERRCODE = '22023';
    END IF;
    IF s.status <> 'agendada' THEN
      RAISE EXCEPTION 'd2_sessao_nao_agendada' USING ERRCODE = '22023';
    END IF;
    SELECT id INTO g FROM public.patient_guardians
     WHERE id = p_guardian_id AND clinic_id = p_clinic_id AND patient_id = s.patient_id
       AND is_financial_guardian AND archived_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'd2_responsavel' USING ERRCODE = '22023';
    END IF;
    v_start := ((s.session_date + coalesce(s.start_time, time '00:00')) AT TIME ZONE 'America/Sao_Paulo');
    IF p_agreed_at > v_start THEN
      RAISE EXCEPTION 'd2_aceite_depois_da_sessao' USING ERRCODE = '22023';
    END IF;
    v_cov := public.session_plan_coverage(s.id);
    IF v_cov = 'coberta' THEN
      RAISE EXCEPTION 'd2_plano_cobre' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.session_private_agreements
      (clinic_id, session_id, patient_id, guardian_id, agreed_at, agreement_channel,
       price_reference, reason, computed_coverage, recorded_by)
    VALUES
      (p_clinic_id, s.id, s.patient_id, p_guardian_id, p_agreed_at, p_channel,
       coalesce(nullif(btrim(p_price_reference), ''), 'tabela particular vigente da clínica, informada ao responsável'),
       btrim(p_reason), v_cov, p_recorded_by);

    UPDATE public.clinic_sessions
       SET coverage_status            = 'particular',
           insurance_authorization_id = NULL,
           coverage_note              = NULL,
           private_agreed_guardian_id = p_guardian_id,
           private_agreed_at          = p_agreed_at,
           coverage_decided_by        = p_recorded_by,
           coverage_decided_at        = now()
     WHERE id = s.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.record_private_session_agreement(uuid, uuid[], uuid, timestamptz, text, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_private_session_agreement(uuid, uuid[], uuid, timestamptz, text, text, uuid, text)
  TO service_role;

-- ── 5. A sessão só vira particular com aceite registrado e fora da senha ────
-- (só o responsável financeiro cadastrado; o aceite vem antes da sessão;
--  recusado quando o plano cobre: cobrar particular de sessão coberta é indevido)
CREATE OR REPLACE FUNCTION public.assert_private_session_agreement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.coverage_status = 'particular' THEN
    IF (TG_OP = 'INSERT' OR OLD.coverage_status IS DISTINCT FROM 'particular')
       AND NOT EXISTS (SELECT 1 FROM public.session_private_agreements a WHERE a.session_id = NEW.id) THEN
      RAISE EXCEPTION 'd2_particular_sem_aceite' USING ERRCODE = '23514';
    END IF;
    IF NEW.insurance_authorization_id IS NOT NULL THEN
      RAISE EXCEPTION 'd2_particular_com_senha' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assert_private_session_agreement() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_private_session_agreement ON public.clinic_sessions;
CREATE TRIGGER trg_private_session_agreement
  BEFORE INSERT OR UPDATE OF coverage_status, insurance_authorization_id ON public.clinic_sessions
  FOR EACH ROW EXECUTE FUNCTION public.assert_private_session_agreement();
