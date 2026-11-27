-- ============================================================================
-- R4-D · Convênio da fatia 1 (F1-05, F1-06) · parte 1 de 3
-- Trilha de edição da autorização e coerência do vínculo sessão-autorização.
--
-- Depende do modelo da parte A (20261127100300_r3_insurance_coverage_authorizations):
-- especialidade, renewal_of e status novos em insurance_authorizations;
-- patient_id e specialty em clinic_sessions.
--
-- Regras (PRD 50 F1-05/F1-06; doc 46 §5.1; decisão A15):
--  * renovar = linha nova com renewal_of; a anterior nunca é sobrescrita;
--  * toda criação, edição e renovação fica na trilha (append-only);
--  * a senha (password) nunca vai para a trilha: só o fato de que mudou;
--  * sessão só se liga a autorização do MESMO paciente e da MESMA especialidade
--    (a mesma clínica já é garantida pelo gatilho assert_same_clinic_reference da A).
-- Só TEAmo - Dev até aprovação (produção = nível C). Sem valores em reais.
-- ============================================================================

-- ── 1. Trilha de edição ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.insurance_authorization_edits (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id        uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  authorization_id uuid NOT NULL REFERENCES public.insurance_authorizations(id) ON DELETE RESTRICT,
  action           text NOT NULL CHECK (action IN ('criada','editada','renovada')),
  changed_fields   jsonb NOT NULL DEFAULT '{}'::jsonb,
  changed_by       uuid REFERENCES auth.users(id),
  changed_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS iae_authorization_idx
  ON public.insurance_authorization_edits (authorization_id, changed_at);

-- RLS antes de qualquer INSERT. Leitura: coordenação e faturamento.
-- Escrita: só pelo gatilho (SECURITY DEFINER). Sem UPDATE/DELETE para ninguém.
ALTER TABLE public.insurance_authorization_edits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.insurance_authorization_edits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.insurance_authorization_edits TO authenticated;
GRANT SELECT, INSERT ON public.insurance_authorization_edits TO service_role;
DROP POLICY IF EXISTS iae_select ON public.insurance_authorization_edits;
CREATE POLICY iae_select ON public.insurance_authorization_edits
  FOR SELECT TO authenticated
  USING (public.has_clinic_role(clinic_id, ARRAY['coordinator','billing']));

CREATE OR REPLACE FUNCTION public.insurance_authorization_edits_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'A trilha de edição da autorização não pode ser alterada nem apagada.'
    USING ERRCODE = '42501';
END $$;
REVOKE ALL ON FUNCTION public.insurance_authorization_edits_append_only() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_iae_append_only ON public.insurance_authorization_edits;
CREATE TRIGGER trg_iae_append_only BEFORE UPDATE OR DELETE ON public.insurance_authorization_edits
  FOR EACH ROW EXECUTE FUNCTION public.insurance_authorization_edits_append_only();

CREATE OR REPLACE FUNCTION public.log_insurance_authorization_edit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_diff jsonb := '{}'::jsonb;
  v_old  jsonb;
  v_new  jsonb;
  k      text;
  -- campos que contam para a trilha (sessions_used/updated_at são derivados)
  v_fields text[] := ARRAY['insurance_plan','authorization_number','specialty','procedure_code','table_code',
                           'coverage_id','valid_from','valid_until','sessions_authorized','status',
                           'password_valid_until','insurer_guide_number','authorized_at','requested_qty',
                           'by_court_order','denial_reason_code','renewal_of','deleted_at','notes'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.insurance_authorization_edits (clinic_id, authorization_id, action, changed_fields, changed_by)
    VALUES (NEW.clinic_id, NEW.id,
            CASE WHEN NEW.renewal_of IS NULL THEN 'criada' ELSE 'renovada' END,
            jsonb_build_object('sessions_authorized', NEW.sessions_authorized,
                               'valid_from', NEW.valid_from, 'valid_until', NEW.valid_until,
                               'specialty', NEW.specialty, 'renewal_of', NEW.renewal_of),
            coalesce(auth.uid(), NEW.created_by));
    RETURN NULL;
  END IF;

  v_old := to_jsonb(OLD);
  v_new := to_jsonb(NEW);
  FOREACH k IN ARRAY v_fields LOOP
    IF (v_old -> k) IS DISTINCT FROM (v_new -> k) THEN
      v_diff := v_diff || jsonb_build_object(k, jsonb_build_object('de', v_old -> k, 'para', v_new -> k));
    END IF;
  END LOOP;
  -- Senha: só registra que mudou, nunca o valor (doc 46 §5.3 item 9; doc 52 T16).
  IF OLD.password IS DISTINCT FROM NEW.password THEN
    v_diff := v_diff || jsonb_build_object('password', 'alterada');
  END IF;

  IF v_diff <> '{}'::jsonb THEN
    INSERT INTO public.insurance_authorization_edits (clinic_id, authorization_id, action, changed_fields, changed_by)
    VALUES (NEW.clinic_id, NEW.id, 'editada', v_diff, coalesce(auth.uid(), NEW.updated_by));
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.log_insurance_authorization_edit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_log_insurance_authorization_edit ON public.insurance_authorizations;
CREATE TRIGGER trg_log_insurance_authorization_edit
  AFTER INSERT OR UPDATE ON public.insurance_authorizations
  FOR EACH ROW EXECUTE FUNCTION public.log_insurance_authorization_edit();

-- ── 2. Regras de dados da autorização (F1-05, erro) ─────────────────────────
-- Quantidade > 0 e validade não anterior ao início (ia_valid_range é da A).
ALTER TABLE public.insurance_authorizations DROP CONSTRAINT IF EXISTS ia_sessions_authorized_positive;
ALTER TABLE public.insurance_authorizations ADD CONSTRAINT ia_sessions_authorized_positive
  CHECK (sessions_authorized > 0) NOT VALID;

-- O contador legado deixa de ser fonte da verdade (doc 53 parte D; PRD F1-06).
COMMENT ON COLUMN public.insurance_authorizations.sessions_used IS
  'LEGADO. Não usar para saldo: a fonte da verdade é a view v_authorization_balance (R4-D). '
  'Divergência com a view aparece como legacy_divergent (alerta R5).';
COMMENT ON COLUMN public.insurance_authorizations.sessions_remaining IS
  'LEGADO (coluna gerada do contador). Use v_authorization_balance.sessions_remaining.';

-- ── 3. Vínculo sessão-autorização: mesmo paciente, mesma especialidade ──────
CREATE OR REPLACE FUNCTION public.assert_session_authorization_match()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a record;
BEGIN
  IF NEW.insurance_authorization_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT patient_profile_id, specialty, deleted_at, status INTO a
    FROM public.insurance_authorizations WHERE id = NEW.insurance_authorization_id;
  IF NOT FOUND OR a.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Autorização não encontrada.' USING ERRCODE = '23503';
  END IF;
  IF NEW.patient_id IS NOT NULL AND a.patient_profile_id <> NEW.patient_id THEN
    RAISE EXCEPTION 'A autorização é de outra criança.' USING ERRCODE = '23514';
  END IF;
  IF NEW.specialty IS NOT NULL AND a.specialty IS NOT NULL AND NEW.specialty <> a.specialty THEN
    RAISE EXCEPTION 'A autorização é de outra especialidade.' USING ERRCODE = '23514';
  END IF;
  IF a.status IN ('negada','cancelada','solicitada') THEN
    RAISE EXCEPTION 'Esta autorização não foi liberada pelo plano.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assert_session_authorization_match() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_session_authorization_match ON public.clinic_sessions;
CREATE TRIGGER trg_session_authorization_match
  BEFORE INSERT OR UPDATE OF insurance_authorization_id, patient_id, specialty ON public.clinic_sessions
  FOR EACH ROW EXECUTE FUNCTION public.assert_session_authorization_match();
