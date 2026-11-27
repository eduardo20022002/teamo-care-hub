-- ============================================================================
-- security(db): reforço das funções SECURITY DEFINER e do search_path
-- Missão S2 (27/11/2026) · Segurança e LGPD TEAmo
--
-- Alertas do Security Advisor (produção, 26/11/2026):
--   0028/0029  12 funções SECURITY DEFINER executáveis por anon e authenticated
--              via /rest/v1/rpc
--   0011       6 funções com search_path mutável
--   0008       3 tabelas com RLS e sem policy (analytics_events, campaign_sends,
--              user_sessions)
--
-- Regras usadas (conferidas no código em af2707f + patches M7 00-06):
--   * Funções de gatilho NÃO precisam de EXECUTE do papel que faz o INSERT/
--     UPDATE: o Postgres só confere EXECUTE ao criar o gatilho. Revogar é seguro.
--   * schedule_agenda_notifications() é chamada pelo pg_cron (papel postgres,
--     dono) e pela Edge Function agenda-scheduler com service_role. Nenhum
--     cliente chama. Fica só para service_role (e o dono).
--   * has_care_access, has_therapist_parent_access, is_clinic_member e
--     is_clinic_coordinator são usadas DENTRO de 76 policies RLS e são avaliadas
--     com o papel de quem consulta. Continuam com EXECUTE para authenticated;
--     saem de anon e de PUBLIC. Só revelam o vínculo do próprio usuário
--     (auth.uid()), então o alerta 0029 residual nessas 4 é aceito.
--   * O grant que dá acesso ao anon é o de PUBLIC (=X/postgres) além do grant
--     explícito; por isso o REVOKE é FROM PUBLIC, anon.
--   * O formulário público da fila de espera grava por service_role
--     (src/lib/queue.functions.ts:121-240); os gatilhos de prioridade disparam
--     sem precisar de EXECUTE.
--
-- PRÉ-REQUISITO: a migração 20261126120000_rls_to_authenticated_and_write_scopes
-- (patch M7 03). Se ainda existir policy valendo para PUBLIC/anon que chame uma
-- das 4 funções de RLS, o anon passaria a receber "permission denied for
-- function" em vez de lista vazia. A checagem abaixo aborta nesse caso.
-- ============================================================================

DO $$
DECLARE
  v_bad int;
BEGIN
  SELECT count(*) INTO v_bad
  FROM pg_policies
  WHERE schemaname IN ('public', 'storage')
    AND (roles && ARRAY['public', 'anon']::name[])
    AND (coalesce(qual, '') || coalesce(with_check, '')) ~
        '(has_care_access|has_therapist_parent_access|is_clinic_member|is_clinic_coordinator)\(';
  IF v_bad > 0 THEN
    RAISE EXCEPTION
      'Abortado: % policies para PUBLIC/anon usam funções de RLS. Aplique antes 20261126120000 (patch M7 03).',
      v_bad;
  END IF;
END $$;

-- ── 1. Funções de gatilho SECURITY DEFINER: nenhum papel de cliente executa ──
REVOKE EXECUTE ON FUNCTION public.calculate_queue_priority()           FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_parent_documents_limit()     FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_parent_records_limit()       FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_therapist_recurrence_plan()  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_clinic_plan_self_change()    FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_self_admin_elevation()       FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.record_queue_priority_history()      FROM PUBLIC, anon, authenticated;

-- ── 2. Função do agendador (pg_cron como dono; Edge Function com service_role) ─
REVOKE EXECUTE ON FUNCTION public.schedule_agenda_notifications()      FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.schedule_agenda_notifications()      TO service_role;

-- ── 3. Funções usadas nas policies RLS: fora de anon/PUBLIC, mantém authenticated
REVOKE EXECUTE ON FUNCTION public.has_care_access(uuid)                FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.has_therapist_parent_access(uuid)    FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_clinic_member(uuid)               FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_clinic_coordinator(uuid)          FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.has_care_access(uuid)                TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.has_therapist_parent_access(uuid)    TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.is_clinic_member(uuid)               TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.is_clinic_coordinator(uuid)          TO authenticated, service_role;

-- ── 4. search_path fixo nas 6 funções de gatilho SECURITY INVOKER ───────────
-- Corpos usam nomes sem schema (ex.: decrement_insurance_quota -> insurance_authorizations),
-- então o caminho fixo é public, com pg_temp por último.
ALTER FUNCTION public.set_updated_at()                          SET search_path = public, pg_temp;
ALTER FUNCTION public.decrement_insurance_quota()               SET search_path = public, pg_temp;
ALTER FUNCTION public.clinic_sessions_set_updated_at()          SET search_path = public, pg_temp;
ALTER FUNCTION public.clinic_replacements_set_updated_at()      SET search_path = public, pg_temp;
ALTER FUNCTION public.set_session_records_updated_at()          SET search_path = public, pg_temp;
ALTER FUNCTION public.update_queue_priority_config_updated_at() SET search_path = public, pg_temp;
-- Também não precisam ser chamadas pela API (gatilho não exige EXECUTE).
REVOKE EXECUTE ON FUNCTION public.set_updated_at()                          FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.decrement_insurance_quota()               FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.clinic_sessions_set_updated_at()          FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.clinic_replacements_set_updated_at()      FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_session_records_updated_at()          FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_queue_priority_config_updated_at() FROM PUBLIC, anon, authenticated;

-- ── 5. Tabelas só de servidor: bloqueio explícito para os papéis de cliente ──
-- Conferido no código: analytics_events (src/server/analytics.server.ts),
-- user_sessions (src/lib/session-tracking.functions.ts, analytics.server.ts) e
-- campaign_sends (supabase/functions/campaign-*, RPCs campaign_*) só são
-- acessadas com service_role. RLS sem policy já negava tudo; agora a intenção
-- fica explícita (policy RESTRICTIVE false) e o privilégio de tabela some.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['analytics_events', 'campaign_sends', 'user_sessions'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS server_only_no_client_access ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY server_only_no_client_access ON public.%I AS RESTRICTIVE FOR ALL '
      'TO anon, authenticated USING (false) WITH CHECK (false)', t);
    EXECUTE format(
      'COMMENT ON POLICY server_only_no_client_access ON public.%I IS %L', t,
      'Tabela só de servidor (service_role). Nenhum acesso pelo cliente. Missão S2 27/11/2026.');
  END LOOP;
END $$;
