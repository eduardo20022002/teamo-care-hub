-- ============================================================================
-- R3-51 · Fatia 2 · Conferência pré-faturamento por REGRAS determinísticas
-- (doc 42 §7.4, V01-V30; questionamento 7 do Atlas: a IA começa por regras).
--
-- - View clinic_billing_check: uma linha por (sessão de convênio, regra
--   violada) para as regras que o banco já consegue avaliar.
-- - clinic_check_runs/clinic_check_findings: cada conferência rodada fica
--   registrada com a versão das regras; achado "avisa" exige justificativa de
--   quem aceitou (doc 42: "avisa e registra quem decidiu").
-- Só coordenação e faturamento leem. Só TEAmo - Dev até aprovação.
-- ============================================================================

-- Existência de registro assinado da sessão, sem expor o conteúdo clínico ao
-- faturamento (que não lê clinic_session_records).
CREATE OR REPLACE FUNCTION public.session_has_signed_record(p_session_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinic_sessions s
    JOIN public.clinic_session_records r ON r.session_id = s.id AND r.status = 'assinado'
    WHERE s.id = p_session_id
      AND public.has_clinic_role(s.clinic_id, ARRAY['coordinator','billing']))
$$;
REVOKE ALL ON FUNCTION public.session_has_signed_record(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.session_has_signed_record(uuid) TO authenticated, service_role;

CREATE OR REPLACE VIEW public.clinic_billing_check
WITH (security_invoker = true) AS
WITH base AS (
  SELECT s.id AS session_id, s.clinic_id, s.patient_id, s.session_date, s.start_time, s.status,
         s.specialty, s.location, s.actual_start, s.actual_end, s.insurance_authorization_id,
         p.payer_type, ia.valid_from, ia.valid_until, ia.password_valid_until, ia.status AS auth_status,
         ia.sessions_authorized, ia.specialty AS auth_specialty,
         cov.card_number, cov.card_valid_until,
         CASE WHEN s.status = 'realizada' AND s.insurance_authorization_id IS NOT NULL THEN
           row_number() OVER (PARTITION BY s.insurance_authorization_id, (s.status = 'realizada')
                              ORDER BY s.session_date, s.start_time, s.id)
         END AS seq_in_auth
  FROM public.clinic_sessions s
  JOIN public.patient_profiles p ON p.id = s.patient_id
  LEFT JOIN public.insurance_authorizations ia ON ia.id = s.insurance_authorization_id
  LEFT JOIN public.patient_coverages cov ON cov.patient_id = s.patient_id AND cov.is_primary AND cov.archived_at IS NULL
  WHERE p.payer_type IN ('convenio','liminar','misto')
    AND s.coverage_status <> 'particular'
    AND s.status <> 'agendada'
    AND public.has_clinic_role(s.clinic_id, ARRAY['coordinator','billing'])
)
SELECT session_id, clinic_id, patient_id, session_date, rule_id, severity, message FROM (
  SELECT b.*, 'V01' AS rule_id, 'bloqueia' AS severity, 'Carteirinha ausente ou vencida' AS message
    FROM base b WHERE b.payer_type <> 'liminar' AND (b.card_number IS NULL OR b.card_valid_until < b.session_date)
  UNION ALL
  SELECT b.*, 'V05', 'bloqueia', 'Sessão de convênio sem autorização vinculada'
    FROM base b WHERE b.status = 'realizada' AND b.insurance_authorization_id IS NULL
  UNION ALL
  SELECT b.*, 'V06', 'bloqueia', 'Data fora da validade da autorização ou da senha'
    FROM base b WHERE b.insurance_authorization_id IS NOT NULL
     AND (b.session_date NOT BETWEEN b.valid_from AND b.valid_until
          OR (b.password_valid_until IS NOT NULL AND b.session_date > b.password_valid_until))
  UNION ALL
  SELECT b.*, 'V07', 'bloqueia', 'Saldo da autorização excedido'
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
  SELECT b.*, 'V20', 'avisa', 'Atendimento fora da clínica: conferir se o contrato cobre'
    FROM base b WHERE b.status = 'realizada' AND b.location IN ('domicilio','escola')
  UNION ALL
  SELECT b.*, 'V23', 'bloqueia', 'Falta ou cancelamento vinculado à autorização'
    FROM base b WHERE b.status <> 'realizada' AND b.insurance_authorization_id IS NOT NULL
) r;
REVOKE ALL ON public.clinic_billing_check FROM PUBLIC, anon;
GRANT SELECT ON public.clinic_billing_check TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.clinic_check_runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id        uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  reference_month  date NOT NULL CHECK (extract(day FROM reference_month) = 1),
  rules_version    text NOT NULL CHECK (length(rules_version) <= 40),
  sessions_checked integer NOT NULL DEFAULT 0,
  blocking_count   integer NOT NULL DEFAULT 0,
  warning_count    integer NOT NULL DEFAULT 0,
  run_by           uuid REFERENCES auth.users(id),
  run_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ccr_clinic_month_idx ON public.clinic_check_runs (clinic_id, reference_month DESC);

CREATE TABLE IF NOT EXISTS public.clinic_check_findings (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id           uuid NOT NULL REFERENCES public.clinic_check_runs(id) ON DELETE CASCADE,
  clinic_id        uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  session_id       uuid REFERENCES public.clinic_sessions(id) ON DELETE SET NULL,
  authorization_id uuid REFERENCES public.insurance_authorizations(id) ON DELETE SET NULL,
  rule_id          text NOT NULL CHECK (rule_id ~ '^V[0-9]{2}$'),
  severity         text NOT NULL CHECK (severity IN ('bloqueia','avisa')),
  message          text NOT NULL CHECK (length(message) <= 300),
  resolution       text NOT NULL DEFAULT 'pendente'
                   CHECK (resolution IN ('pendente','corrigido','aceito_com_justificativa')),
  justification    text CHECK (justification IS NULL OR length(justification) <= 500),
  resolved_by      uuid REFERENCES auth.users(id),
  resolved_at      timestamptz,
  CHECK (resolution <> 'aceito_com_justificativa' OR (severity = 'avisa' AND justification IS NOT NULL)),
  CHECK ((resolution = 'pendente') = (resolved_at IS NULL))
);
CREATE INDEX IF NOT EXISTS ccf_run_idx ON public.clinic_check_findings (run_id);
CREATE INDEX IF NOT EXISTS ccf_session_idx ON public.clinic_check_findings (session_id);

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('clinic_check_findings', 'run_id',           'clinic_check_runs'),
      ('clinic_check_findings', 'session_id',       'clinic_sessions'),
      ('clinic_check_findings', 'authorization_id', 'insurance_authorizations')) AS t(tbl, col, ref)
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trg_same_clinic_' || r.col, r.tbl);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I, clinic_id ON public.%I '
                   'FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference(%L, %L)',
                   'trg_same_clinic_' || r.col, r.col, r.tbl, r.col, r.ref);
  END LOOP;
END $$;

ALTER TABLE public.clinic_check_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_check_findings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clinic_check_runs, public.clinic_check_findings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.clinic_check_runs TO authenticated;
GRANT SELECT, UPDATE ON public.clinic_check_findings TO authenticated;
GRANT ALL ON public.clinic_check_runs, public.clinic_check_findings TO service_role;
CREATE POLICY ccr_select ON public.clinic_check_runs
  FOR SELECT TO authenticated USING (has_clinic_role(clinic_id, ARRAY['coordinator','billing']));
CREATE POLICY ccf_select ON public.clinic_check_findings
  FOR SELECT TO authenticated USING (has_clinic_role(clinic_id, ARRAY['coordinator','billing']));
CREATE POLICY ccf_resolve ON public.clinic_check_findings
  FOR UPDATE TO authenticated USING (has_clinic_role(clinic_id, ARRAY['coordinator','billing']))
  WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','billing']) AND resolved_by = auth.uid());
