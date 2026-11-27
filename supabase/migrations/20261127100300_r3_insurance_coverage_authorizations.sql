-- ============================================================================
-- R3-51 · Fatia 2 · Convênio do paciente, autorização por especialidade com
-- saldo CALCULADO (view, não contador) e histórico de renovações.
--
-- doc 42 §6.2/§7.2: saldo = autorizadas - sessões vinculadas "realizada";
-- voltar realizada -> falta devolve o saldo. Renovação = nova linha com
-- renewal_of (hoje sobrescreve, clinic-financial.functions.ts:203-213).
-- Nenhum valor monetário nestas tabelas (recepção pode ler sem ver valores).
-- Só TEAmo - Dev até aprovação (produção = nível C).
-- ============================================================================

-- ── 1. Cobertura (carteirinha) ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.patient_coverages (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id             uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  patient_id            uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  kind                  text NOT NULL DEFAULT 'convenio' CHECK (kind IN ('convenio','liminar')),
  insurer_name          text NOT NULL CHECK (length(insurer_name) BETWEEN 2 AND 120),
  insurer_ans_registry  char(6),
  plan_name             text CHECK (plan_name IS NULL OR length(plan_name) <= 120),
  card_number           text CHECK (card_number IS NULL OR length(card_number) <= 20),
  card_valid_until      date,
  holder_name           text CHECK (holder_name IS NULL OR length(holder_name) <= 160),
  judicial_order_number text CHECK (judicial_order_number IS NULL OR length(judicial_order_number) <= 40),
  is_primary            boolean NOT NULL DEFAULT true,
  eligibility_checked_at timestamptz,
  created_by            uuid REFERENCES auth.users(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  archived_at           timestamptz,
  CHECK (kind <> 'liminar' OR judicial_order_number IS NOT NULL),
  CHECK (kind <> 'convenio' OR card_number IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS patient_coverages_primary_uq
  ON public.patient_coverages (patient_id) WHERE is_primary AND archived_at IS NULL;

-- ── 2. Autorização por especialidade ────────────────────────────────────────
ALTER TABLE public.insurance_authorizations
  ADD COLUMN IF NOT EXISTS coverage_id    uuid REFERENCES public.patient_coverages(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS specialty      text CHECK (specialty IS NULL OR specialty IN
      ('aba','fono','to','psicologia','fisioterapia','psicomotricidade','musicoterapia','psicopedagogia','outra')),
  ADD COLUMN IF NOT EXISTS table_code     char(2) CHECK (table_code IS NULL OR table_code IN ('22','00','98')),
  ADD COLUMN IF NOT EXISTS procedure_code text CHECK (procedure_code IS NULL OR procedure_code ~ '^[0-9A-Za-z.\-]{1,12}$'),
  ADD COLUMN IF NOT EXISTS renewal_of     uuid REFERENCES public.insurance_authorizations(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS requested_at   date,
  ADD COLUMN IF NOT EXISTS requested_qty  integer CHECK (requested_qty IS NULL OR requested_qty > 0),
  ADD COLUMN IF NOT EXISTS authorized_at  date,
  ADD COLUMN IF NOT EXISTS password       text CHECK (password IS NULL OR length(password) <= 20),
  ADD COLUMN IF NOT EXISTS password_valid_until date,
  ADD COLUMN IF NOT EXISTS insurer_guide_number text CHECK (insurer_guide_number IS NULL OR length(insurer_guide_number) <= 20),
  ADD COLUMN IF NOT EXISTS denial_reason_code char(4),
  ADD COLUMN IF NOT EXISTS by_court_order boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_by     uuid REFERENCES auth.users(id);

ALTER TABLE public.insurance_authorizations DROP CONSTRAINT IF EXISTS insurance_authorizations_status_check;
ALTER TABLE public.insurance_authorizations ADD CONSTRAINT insurance_authorizations_status_check CHECK (status IN
  ('solicitada','ativa','vencendo','vencida','renovacao_em_andamento','encerrada','negada','cancelada'));
ALTER TABLE public.insurance_authorizations DROP CONSTRAINT IF EXISTS ia_valid_range;
ALTER TABLE public.insurance_authorizations ADD CONSTRAINT ia_valid_range CHECK (valid_until >= valid_from);
ALTER TABLE public.insurance_authorizations DROP CONSTRAINT IF EXISTS ia_not_self_renewal;
ALTER TABLE public.insurance_authorizations ADD CONSTRAINT ia_not_self_renewal CHECK (renewal_of IS DISTINCT FROM id);

CREATE INDEX IF NOT EXISTS ia_patient_specialty_idx
  ON public.insurance_authorizations (patient_profile_id, specialty, valid_until) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS ia_renewal_idx ON public.insurance_authorizations (renewal_of) WHERE renewal_of IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ia_number_uq
  ON public.insurance_authorizations (clinic_id, authorization_number) WHERE deleted_at IS NULL;

-- ── 3. Saldo calculado: o contador sessions_used passa a ser recalculado ─────
-- (soma E estorna), mantendo as telas atuais; a fonte de verdade é a view.
CREATE OR REPLACE FUNCTION public.decrement_insurance_quota()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ids uuid[];
BEGIN
  v_ids := ARRAY[CASE WHEN TG_OP <> 'INSERT' THEN OLD.insurance_authorization_id END,
                 CASE WHEN TG_OP <> 'DELETE' THEN NEW.insurance_authorization_id END];
  UPDATE public.insurance_authorizations ia
     SET sessions_used = (SELECT count(*) FROM public.clinic_sessions s
                           WHERE s.insurance_authorization_id = ia.id AND s.status = 'realizada'),
         updated_at = now()
   WHERE ia.id = ANY (v_ids);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.decrement_insurance_quota() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_decrement_insurance_quota ON public.clinic_sessions;
CREATE TRIGGER trg_decrement_insurance_quota
  AFTER INSERT OR DELETE OR UPDATE OF status, insurance_authorization_id ON public.clinic_sessions
  FOR EACH ROW EXECUTE FUNCTION public.decrement_insurance_quota();

CREATE OR REPLACE VIEW public.insurance_authorization_balance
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
       CASE
         WHEN ia.status IN ('negada','cancelada','encerrada') THEN ia.status
         WHEN current_date > ia.valid_until THEN 'vencida'
         WHEN ia.sessions_authorized - coalesce(u.done, 0) <= 0 THEN 'esgotada'
         WHEN ia.valid_until - current_date <= 15
           OR ia.sessions_authorized - coalesce(u.done, 0) - coalesce(u.scheduled, 0) < 0 THEN 'atencao'
         ELSE 'normal'
       END AS situation
FROM public.insurance_authorizations ia
LEFT JOIN LATERAL (
  SELECT count(*) FILTER (WHERE s.status = 'realizada') AS done,
         count(*) FILTER (WHERE s.status = 'agendada' AND s.session_date >= current_date) AS scheduled
  FROM public.clinic_sessions s
  WHERE s.insurance_authorization_id = ia.id
) u ON true
WHERE ia.deleted_at IS NULL;

-- Histórico de renovações: cadeia renewal_of (raiz -> atual).
CREATE OR REPLACE VIEW public.insurance_authorization_chain
WITH (security_invoker = true) AS
WITH RECURSIVE chain AS (
  SELECT ia.id AS root_id, ia.id, ia.renewal_of, 1 AS depth
  FROM public.insurance_authorizations ia WHERE ia.renewal_of IS NULL AND ia.deleted_at IS NULL
  UNION ALL
  SELECT c.root_id, n.id, n.renewal_of, c.depth + 1
  FROM chain c JOIN public.insurance_authorizations n ON n.renewal_of = c.id AND n.deleted_at IS NULL
)
SELECT root_id, id AS authorization_id, renewal_of, depth FROM chain;

-- ── 4. Mesma clínica ────────────────────────────────────────────────────────
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('patient_coverages',        'patient_id',  'patient_profiles'),
      ('insurance_authorizations', 'coverage_id', 'patient_coverages'),
      ('insurance_authorizations', 'renewal_of',  'insurance_authorizations')) AS t(tbl, col, ref)
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trg_same_clinic_' || r.col, r.tbl);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I, clinic_id ON public.%I '
                   'FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference(%L, %L)',
                   'trg_same_clinic_' || r.col, r.col, r.tbl, r.col, r.ref);
  END LOOP;
END $$;

-- ── 5. RLS por papel ────────────────────────────────────────────────────────
-- Leitura: coordenação, recepção, faturamento; terapeuta/AT/supervisor só dos
-- pacientes da sua equipe (saldo e validade, sem valores: não há valores aqui).
-- Escrita: coordenação, recepção e faturamento. Sem DELETE (deleted_at).
ALTER TABLE public.patient_coverages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.patient_coverages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.patient_coverages TO authenticated;
GRANT ALL ON public.patient_coverages TO service_role;
CREATE POLICY patient_coverages_select ON public.patient_coverages
  FOR SELECT TO authenticated USING (can_read_patient(patient_id));
CREATE POLICY patient_coverages_insert ON public.patient_coverages
  FOR INSERT TO authenticated WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']));
CREATE POLICY patient_coverages_update ON public.patient_coverages
  FOR UPDATE TO authenticated USING (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']))
  WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']));

DROP POLICY IF EXISTS insurance_authorizations_coordinator_all ON public.insurance_authorizations;
DROP POLICY IF EXISTS ia_select ON public.insurance_authorizations;
DROP POLICY IF EXISTS ia_insert ON public.insurance_authorizations;
DROP POLICY IF EXISTS ia_update ON public.insurance_authorizations;
REVOKE DELETE, TRUNCATE ON public.insurance_authorizations FROM anon, authenticated;
REVOKE ALL ON public.insurance_authorizations FROM anon;
CREATE POLICY ia_select ON public.insurance_authorizations
  FOR SELECT TO authenticated USING (can_read_patient(patient_profile_id));
CREATE POLICY ia_insert ON public.insurance_authorizations
  FOR INSERT TO authenticated WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']));
CREATE POLICY ia_update ON public.insurance_authorizations
  FOR UPDATE TO authenticated USING (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']))
  WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist','billing']));

REVOKE ALL ON public.insurance_authorization_balance, public.insurance_authorization_chain FROM PUBLIC, anon;
GRANT SELECT ON public.insurance_authorization_balance, public.insurance_authorization_chain TO authenticated, service_role;
