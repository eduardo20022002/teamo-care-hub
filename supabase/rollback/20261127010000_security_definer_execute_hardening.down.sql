-- Rollback de 20261127010000_security_definer_execute_hardening.sql
-- Devolve exatamente as ACLs lidas em produção em 26/11/2026
-- ({=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}),
-- tira o search_path fixo das 6 funções e remove o bloqueio explícito das 3 tabelas.
-- Usar só se algum fluxo quebrar; reabre os alertas 0008/0011/0028/0029.
BEGIN;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.calculate_queue_priority()', 'public.enforce_parent_documents_limit()',
    'public.enforce_parent_records_limit()', 'public.enforce_therapist_recurrence_plan()',
    'public.prevent_clinic_plan_self_change()', 'public.prevent_self_admin_elevation()',
    'public.record_queue_priority_history()', 'public.schedule_agenda_notifications()',
    'public.has_care_access(uuid)', 'public.has_therapist_parent_access(uuid)',
    'public.is_clinic_member(uuid)', 'public.is_clinic_coordinator(uuid)',
    'public.set_updated_at()', 'public.decrement_insurance_quota()',
    'public.clinic_sessions_set_updated_at()', 'public.clinic_replacements_set_updated_at()',
    'public.set_session_records_updated_at()', 'public.update_queue_priority_config_updated_at()'
  ] LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC, anon, authenticated, service_role', f);
  END LOOP;
END $$;
ALTER FUNCTION public.set_updated_at()                          RESET search_path;
ALTER FUNCTION public.decrement_insurance_quota()               RESET search_path;
ALTER FUNCTION public.clinic_sessions_set_updated_at()          RESET search_path;
ALTER FUNCTION public.clinic_replacements_set_updated_at()      RESET search_path;
ALTER FUNCTION public.set_session_records_updated_at()          RESET search_path;
ALTER FUNCTION public.update_queue_priority_config_updated_at() RESET search_path;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['analytics_events', 'campaign_sends', 'user_sessions'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS server_only_no_client_access ON public.%I', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO anon, authenticated', t);
  END LOOP;
END $$;
COMMIT;

-- Rollback de 20261127010100_move_pg_net_to_extensions.sql (se necessário):
-- DROP EXTENSION IF EXISTS pg_net; CREATE EXTENSION pg_net WITH SCHEMA public;
