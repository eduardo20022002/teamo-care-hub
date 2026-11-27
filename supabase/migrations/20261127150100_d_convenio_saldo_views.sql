-- ============================================================================
-- R4-D · Convênio da fatia 1 (F1-06) · parte 2 de 3
-- Saldo por senha CALCULADO a partir das sessões (view), com baixa ao marcar
-- "realizada" e estorno automático ao desfazer: não há contador.
--
--   saldo = autorizadas - realizadas vinculadas dentro da validade
--   (PRD 50 F1-06; doc 42 §7.5 e :417; doc 46 §5.3 casos 1, 2 e 4)
--
-- v_session_coverage: situação de cada sessão frente à senha (V05, V06, V07).
--   A 9ª realizada de uma senha de 8 fica "acima_do_autorizado" e
--   billable = false ("não faturável"), sem apagar nem alterar a sessão.
--   Agendadas também recebem a projeção (para o aviso "Sem cobertura").
-- v_authorization_balance: saldo, agendadas futuras, dias para vencer e
--   divergência com o contador legado (R5).
--
-- Datas: "hoje" é o dia de São Paulo, não o UTC do servidor (doc 03).
-- security_invoker: quem consulta só vê o que a RLS das tabelas-base deixa.
-- Nenhuma coluna de senha, guia ou valor sai nestas views (mínimo necessário).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.clinic_today()
RETURNS date LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date
$$;
GRANT EXECUTE ON FUNCTION public.clinic_today() TO authenticated, service_role;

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
         (ia.id IS NOT NULL AND s.session_date BETWEEN ia.valid_from AND ia.valid_until) AS in_validity
    FROM public.clinic_sessions s
    LEFT JOIN public.insurance_authorizations ia
      ON ia.id = s.insurance_authorization_id AND ia.deleted_at IS NULL
), ranked AS (
  SELECT l.*,
         -- posição entre as realizadas da senha (ordem da data, depois hora e id)
         CASE WHEN l.in_validity AND l.status = 'realizada' THEN
           row_number() OVER (PARTITION BY l.authorization_id, (l.in_validity AND l.status = 'realizada')
                              ORDER BY l.session_date, l.start_time, l.session_id) END AS done_rank,
         -- posição entre as agendadas da senha, depois de todas as realizadas
         CASE WHEN l.in_validity AND l.status = 'agendada' THEN
           row_number() OVER (PARTITION BY l.authorization_id, (l.in_validity AND l.status = 'agendada')
                              ORDER BY l.session_date, l.start_time, l.session_id) END AS sched_rank,
         count(*) FILTER (WHERE l.in_validity AND l.status = 'realizada')
           OVER (PARTITION BY l.authorization_id) AS done_total
    FROM linked l
)
SELECT r.session_id,
       r.clinic_id,
       r.patient_id,
       r.specialty,
       r.session_date,
       r.status,
       r.authorization_id,
       r.sessions_authorized,
       CASE WHEN r.status = 'realizada' THEN r.done_rank::int
            WHEN r.status = 'agendada'  THEN (r.done_total + r.sched_rank)::int END AS position_in_authorization,
       CASE
         WHEN r.status NOT IN ('realizada','agendada')            THEN 'nao_se_aplica'
         WHEN r.authorization_id IS NULL                          THEN 'sem_autorizacao'      -- V05
         WHEN NOT r.in_validity                                   THEN 'fora_da_validade'     -- V06
         WHEN r.status = 'realizada' AND r.done_rank > r.sessions_authorized
                                                                  THEN 'acima_do_autorizado'  -- V07
         WHEN r.status = 'agendada'  AND r.done_total + r.sched_rank > r.sessions_authorized
                                                                  THEN 'acima_do_autorizado'  -- V07 (projeção)
         ELSE 'coberta'
       END AS coverage,
       (r.status = 'realizada' AND r.in_validity AND r.done_rank <= r.sessions_authorized) AS billable,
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
    SELECT (count(*) FILTER (WHERE s.status = 'realizada'
                              AND s.session_date BETWEEN ia.valid_from AND ia.valid_until))::int AS done,
           (count(*) FILTER (WHERE s.status = 'realizada'))::int                                AS done_any,
           (count(*) FILTER (WHERE s.status = 'agendada'
                              AND s.session_date >= public.clinic_today()
                              AND s.session_date <= ia.valid_until))::int                  AS scheduled,
           (count(*) FILTER (WHERE s.status = 'agendada'
                              AND s.session_date BETWEEN public.clinic_today() AND public.clinic_today() + 14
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
  'R4-D: saldo por senha calculado pelas sessões realizadas dentro da validade. Fonte da verdade do saldo (substitui sessions_used).';
COMMENT ON VIEW public.v_session_coverage IS
  'R4-D: situação de cada sessão frente à senha (V05 sem autorização, V06 fora da validade, V07 acima do autorizado). billable=false = não faturável.';
