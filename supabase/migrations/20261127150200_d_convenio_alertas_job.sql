-- ============================================================================
-- R4-D · Convênio da fatia 1 (F1-07) · parte 3 de 3
-- Tarefas "Renovar" geradas por JOB diário idempotente, nunca pelo GET.
--
-- Corrige o defeito apontado pela IA de Produto (R-IA-4): cada carga da tela
-- gravava um aviso novo (clinic-financial.functions.ts:352-382).
--
-- Regras (doc 46 §5.3 caso 3; PRD 50 F1-07; doc 42 :556):
--  * marcos de 30, 15 e 7 dias antes da validade, uma única vez por marco;
--  * se o job só "vê" a senha depois de um marco (ex.: cadastrada com 10 dias),
--    cria apenas o marco corrente (15), sem disparar os anteriores;
--  * saldo esgotado (realizadas >= autorizadas) cria a tarefa "Renovar";
--  * rodar o job N vezes no mesmo dia não duplica (UNIQUE + ON CONFLICT);
--  * senha renovada, encerrada, negada ou cancelada fecha as tarefas abertas.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.insurance_authorization_alerts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id        uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  authorization_id uuid NOT NULL REFERENCES public.insurance_authorizations(id) ON DELETE RESTRICT,
  patient_id       uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  kind             text NOT NULL CHECK (kind IN ('vence_30','vence_15','vence_7','saldo_esgotado')),
  due_date         date NOT NULL,          -- validade da senha quando o alerta nasceu
  created_at       timestamptz NOT NULL DEFAULT now(),
  resolved_at      timestamptz,
  resolved_by      uuid REFERENCES auth.users(id),
  resolution       text CHECK (resolution IS NULL OR resolution IN ('renovada','dispensada','automatica')),
  CONSTRAINT iaa_once_per_milestone UNIQUE (authorization_id, kind, due_date),
  CHECK ((resolved_at IS NULL) = (resolution IS NULL))
);
CREATE INDEX IF NOT EXISTS iaa_clinic_open_idx
  ON public.insurance_authorization_alerts (clinic_id, created_at) WHERE resolved_at IS NULL;

-- RLS antes do primeiro INSERT. Alertas de convênio: coordenação e faturamento
-- (PRD 50, "Alertas do Hoje"). Recepção, terapeuta e família: nada.
-- authenticated só pode marcar como resolvido; INSERT é do job (service_role).
ALTER TABLE public.insurance_authorization_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.insurance_authorization_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.insurance_authorization_alerts TO authenticated;
GRANT UPDATE (resolved_at, resolved_by, resolution) ON public.insurance_authorization_alerts TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.insurance_authorization_alerts TO service_role;
DROP POLICY IF EXISTS iaa_select ON public.insurance_authorization_alerts;
DROP POLICY IF EXISTS iaa_resolve ON public.insurance_authorization_alerts;
CREATE POLICY iaa_select ON public.insurance_authorization_alerts
  FOR SELECT TO authenticated
  USING (public.has_clinic_role(clinic_id, ARRAY['coordinator','billing']));
CREATE POLICY iaa_resolve ON public.insurance_authorization_alerts
  FOR UPDATE TO authenticated
  USING (public.has_clinic_role(clinic_id, ARRAY['coordinator','billing']))
  WITH CHECK (public.has_clinic_role(clinic_id, ARRAY['coordinator','billing']));

-- Marco corrente para N dias até vencer (NULL fora da janela 0..30).
CREATE OR REPLACE FUNCTION public.insurance_alert_milestone(p_days integer)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT CASE WHEN p_days IS NULL OR p_days < 0 OR p_days > 30 THEN NULL
              WHEN p_days <= 7  THEN 'vence_7'
              WHEN p_days <= 15 THEN 'vence_15'
              ELSE 'vence_30' END
$$;
GRANT EXECUTE ON FUNCTION public.insurance_alert_milestone(integer) TO authenticated, service_role;

-- Job idempotente. Devolve quantas tarefas novas criou.
CREATE OR REPLACE FUNCTION public.generate_insurance_alerts(p_today date DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_today date := coalesce(p_today, public.clinic_today());
  v_new   integer := 0;
  v_n     integer;
BEGIN
  -- 1. Fecha tarefas de senhas que não precisam mais de ação.
  UPDATE public.insurance_authorization_alerts al
     SET resolved_at = now(), resolution = 'automatica'
   WHERE al.resolved_at IS NULL
     AND EXISTS (
       SELECT 1 FROM public.insurance_authorizations ia
        WHERE ia.id = al.authorization_id
          AND (ia.deleted_at IS NOT NULL
               OR ia.status IN ('encerrada','negada','cancelada')
               OR EXISTS (SELECT 1 FROM public.insurance_authorizations n
                           WHERE n.renewal_of = ia.id AND n.deleted_at IS NULL)));

  -- 2. Marcos de vencimento (30/15/7), um por marco.
  INSERT INTO public.insurance_authorization_alerts (clinic_id, authorization_id, patient_id, kind, due_date)
  SELECT ia.clinic_id, ia.id, ia.patient_profile_id,
         public.insurance_alert_milestone(ia.valid_until - v_today), ia.valid_until
    FROM public.insurance_authorizations ia
   WHERE ia.deleted_at IS NULL
     AND ia.status IN ('ativa','vencendo','renovacao_em_andamento')
     AND public.insurance_alert_milestone(ia.valid_until - v_today) IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.insurance_authorizations n
                      WHERE n.renewal_of = ia.id AND n.deleted_at IS NULL)
  ON CONFLICT ON CONSTRAINT iaa_once_per_milestone DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_new := v_new + v_n;

  -- 3. Saldo esgotado (inclui a 9ª de 8): tarefa "Renovar".
  INSERT INTO public.insurance_authorization_alerts (clinic_id, authorization_id, patient_id, kind, due_date)
  SELECT ia.clinic_id, ia.id, ia.patient_profile_id, 'saldo_esgotado', ia.valid_until
    FROM public.insurance_authorizations ia
   WHERE ia.deleted_at IS NULL
     AND ia.status IN ('ativa','vencendo','renovacao_em_andamento')
     AND ia.valid_until >= v_today
     AND NOT EXISTS (SELECT 1 FROM public.insurance_authorizations n
                      WHERE n.renewal_of = ia.id AND n.deleted_at IS NULL)
     AND (SELECT count(*) FROM public.clinic_sessions s
           WHERE s.insurance_authorization_id = ia.id AND s.status = 'realizada'
             AND s.session_date BETWEEN ia.valid_from AND ia.valid_until) >= ia.sessions_authorized
  ON CONFLICT ON CONSTRAINT iaa_once_per_milestone DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_new := v_new + v_n;

  RETURN v_new;
END $$;
-- Só o job (pg_cron como postgres) e o servidor (service_role) executam.
REVOKE ALL ON FUNCTION public.generate_insurance_alerts(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_insurance_alerts(date) TO service_role;

-- Agenda diária: 06h de São Paulo = 09h UTC. cron.schedule com o mesmo nome
-- substitui o anterior (idempotente). Em Postgres sem pg_cron (CI local), pula.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('generate-insurance-alerts', '0 9 * * *',
                          'SELECT public.generate_insurance_alerts()');
  END IF;
END $$;
