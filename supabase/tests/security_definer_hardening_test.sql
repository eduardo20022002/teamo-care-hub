-- ============================================================================
-- Testes (pgTAP) · Missão S2 · reforço das funções SECURITY DEFINER
--   migração 20261127010000_security_definer_execute_hardening.sql
--
-- Prova que:
--   * anon não executa mais nenhuma das 12 funções do alerta 0028;
--   * authenticated não executa gatilhos nem o agendador;
--   * as policies RLS que usam has_care_access / has_therapist_parent_access /
--     is_clinic_member / is_clinic_coordinator continuam funcionando;
--   * nenhuma consulta de anon ou de usuário logado passa a falhar com
--     "permission denied for function";
--   * os gatilhos continuam disparando (inclusive os que bloqueiam abuso);
--   * o agendador continua rodando como dono (pg_cron) e como service_role.
-- Só dados fictícios "QA". Nunca rodar contra produção.
-- ============================================================================
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(32);

-- ── 0. Listas ───────────────────────────────────────────────────────────────
CREATE TEMP TABLE s2_fn (sig regprocedure, kind text) ON COMMIT DROP;
INSERT INTO s2_fn VALUES
  ('public.calculate_queue_priority()', 'trigger'),
  ('public.enforce_parent_documents_limit()', 'trigger'),
  ('public.enforce_parent_records_limit()', 'trigger'),
  ('public.enforce_therapist_recurrence_plan()', 'trigger'),
  ('public.prevent_clinic_plan_self_change()', 'trigger'),
  ('public.prevent_self_admin_elevation()', 'trigger'),
  ('public.record_queue_priority_history()', 'trigger'),
  ('public.schedule_agenda_notifications()', 'cron'),
  ('public.has_care_access(uuid)', 'rls'),
  ('public.has_therapist_parent_access(uuid)', 'rls'),
  ('public.is_clinic_member(uuid)', 'rls'),
  ('public.is_clinic_coordinator(uuid)', 'rls'),
  ('public.set_updated_at()', 'invoker'),
  ('public.decrement_insurance_quota()', 'invoker'),
  ('public.clinic_sessions_set_updated_at()', 'invoker'),
  ('public.clinic_replacements_set_updated_at()', 'invoker'),
  ('public.set_session_records_updated_at()', 'invoker'),
  ('public.update_queue_priority_config_updated_at()', 'invoker');
GRANT SELECT ON s2_fn TO anon, authenticated, service_role;

-- ── 1. Catálogo ─────────────────────────────────────────────────────────────
SELECT is((SELECT count(*)::int FROM s2_fn WHERE has_function_privilege('anon', sig, 'EXECUTE')),
  0, '0028: anon não executa nenhuma das 18 funções');

SELECT is((SELECT count(*)::int FROM s2_fn f, pg_proc p, aclexplode(p.proacl) a
            WHERE p.oid = f.sig AND a.grantee = 0),
  0, 'nenhuma das 18 funções tem EXECUTE para PUBLIC');

SELECT is((SELECT count(*)::int FROM s2_fn WHERE kind IN ('trigger', 'cron', 'invoker')
            AND has_function_privilege('authenticated', sig, 'EXECUTE')),
  0, '0029: authenticated não executa gatilhos nem o agendador');

SELECT is((SELECT count(*)::int FROM s2_fn WHERE kind = 'rls'
            AND has_function_privilege('authenticated', sig, 'EXECUTE')),
  4, 'authenticated mantém EXECUTE nas 4 funções usadas em policies');

SELECT ok(has_function_privilege('service_role', 'public.schedule_agenda_notifications()', 'EXECUTE'),
  'service_role mantém EXECUTE no agendador (Edge Function agenda-scheduler)');

SELECT is((SELECT count(*)::int FROM s2_fn f JOIN pg_proc p ON p.oid = f.sig
            WHERE NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')),
  0, '0011: as 18 funções têm search_path fixo');

SELECT is((SELECT count(*)::int FROM unnest(ARRAY['analytics_events','campaign_sends','user_sessions']) t
            WHERE has_table_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE')
               OR has_table_privilege('authenticated', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE')),
  0, '0008: tabelas só de servidor sem privilégio para anon/authenticated');

SELECT is((SELECT count(DISTINCT tablename)::int FROM pg_policies
            WHERE schemaname = 'public' AND policyname = 'server_only_no_client_access'),
  3, '0008: as 3 tabelas têm policy explícita de bloqueio');

-- ── 2. Fixtures fictícias ───────────────────────────────────────────────────
SET LOCAL session_replication_role = replica;
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-a000-0000000000a1', 'qa-s2-pai@example.test'),
  ('00000000-0000-4000-a000-0000000000a2', 'qa-s2-cuidador@example.test'),
  ('00000000-0000-4000-a000-0000000000a3', 'qa-s2-coord@example.test'),
  ('00000000-0000-4000-a000-0000000000a4', 'qa-s2-estranho@example.test');
INSERT INTO public.profiles (id, email, user_type, is_admin, parent_plan) VALUES
  ('00000000-0000-4000-a000-0000000000a1', 'qa-s2-pai@example.test', 'parent', false, 'free'),
  ('00000000-0000-4000-a000-0000000000a2', 'qa-s2-cuidador@example.test', 'parent', false, 'free'),
  ('00000000-0000-4000-a000-0000000000a3', 'qa-s2-coord@example.test', 'therapist', false, 'free'),
  ('00000000-0000-4000-a000-0000000000a4', 'qa-s2-estranho@example.test', 'parent', false, 'free');
INSERT INTO public.children (id, user_id, name, birth_date) VALUES
  ('00000000-0000-4000-b000-0000000000b1', '00000000-0000-4000-a000-0000000000a1', 'Criança QA S2', '2020-01-01');
INSERT INTO public.care_access (owner_id, caregiver_id, child_id, invite_id, role, relation, alias, status) VALUES
  ('00000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-0000000000a2',
   '00000000-0000-4000-b000-0000000000b1', gen_random_uuid(), 'viewer', 'avo', 'QA', 'active');
INSERT INTO public.clinics (id, name, owner_id, slug, clinic_plan) VALUES
  ('00000000-0000-4000-c000-0000000000c1', 'Clínica QA S2', '00000000-0000-4000-a000-0000000000a3', 'qa-s2', 'free');
INSERT INTO public.clinic_members (clinic_id, user_id, role, joined_at) VALUES
  ('00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000000a3', 'coordinator', now());
INSERT INTO public.queue_entries (id, clinic_id, child_name, child_birthdate, responsavel_nome, responsavel_email) VALUES
  ('00000000-0000-4000-d000-0000000000d1', '00000000-0000-4000-c000-0000000000c1',
   'Criança QA fila', '2021-01-01', 'Resp QA', 'qa-s2-fila@example.test');
SET LOCAL session_replication_role = origin;

-- Laço que consulta todas as tabelas e views do schema public com o papel atual
-- e guarda só os erros de "permission denied for function".
CREATE OR REPLACE FUNCTION pg_temp.s2_scan() RETURNS text LANGUAGE plpgsql AS $$
DECLARE r record; errs text := '';
BEGIN
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v', 'm', 'p') ORDER BY 1 LOOP
    BEGIN
      EXECUTE format('SELECT count(*) FROM public.%I', r.relname);
    EXCEPTION WHEN insufficient_privilege THEN
      IF SQLERRM ILIKE '%function%' THEN errs := errs || r.relname || ' '; END IF;
    END;
  END LOOP;
  RETURN errs;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.s2_scan() TO anon, authenticated;

-- ── 3. anon ────────────────────────────────────────────────────────────────
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

SELECT throws_ok($$SELECT public.is_clinic_member('00000000-0000-4000-c000-0000000000c1')$$,
  '42501', NULL, 'anon: /rpc/is_clinic_member recusado');
SELECT throws_ok($$SELECT public.has_care_access('00000000-0000-4000-b000-0000000000b1')$$,
  '42501', NULL, 'anon: /rpc/has_care_access recusado');
SELECT throws_ok($$SELECT public.schedule_agenda_notifications()$$,
  '42501', NULL, 'anon: /rpc/schedule_agenda_notifications recusado');
SELECT is(pg_temp.s2_scan(), '', 'anon: nenhuma tabela/view passa a falhar por permissão de função');
SELECT is((SELECT count(*)::int FROM public.children), 0, 'anon continua sem ler crianças');

RESET ROLE;

-- ── 4. authenticated: estranho ──────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a4","role":"authenticated"}', true);

SELECT throws_ok($$SELECT public.schedule_agenda_notifications()$$,
  '42501', NULL, 'authenticated: /rpc/schedule_agenda_notifications recusado');
SELECT throws_ok($$SELECT public.calculate_queue_priority()$$,
  '42501', NULL, 'authenticated: função de gatilho não é executável pela API');
SELECT is(public.is_clinic_member('00000000-0000-4000-c000-0000000000c1'), false,
  'estranho: is_clinic_member responde só sobre o próprio vínculo (false)');
SELECT is((SELECT count(*)::int FROM public.queue_entries), 0, 'estranho não lê a fila da clínica');
SELECT is(pg_temp.s2_scan(), '', 'estranho logado: nenhuma tabela/view falha por permissão de função');
RESET ROLE;

-- ── 5. authenticated: cuidador (has_care_access dentro da policy) ───────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a2","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM public.children), 1, 'cuidador lê a criança via has_care_access');
RESET ROLE;

-- ── 6. authenticated: responsável (gatilhos disparam sem EXECUTE) ───────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a1","role":"authenticated"}', true);
SELECT lives_ok($$INSERT INTO public.attendance_records (user_id, child_id, professional_name, category, content, record_date)
  VALUES ('00000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-b000-0000000000b1', 'Prof QA', 'geral', 'Registro QA', current_date)$$,
  'responsável grava registro (gatilho enforce_parent_records_limit dispara)');
SELECT throws_ok($$UPDATE public.profiles SET is_admin = true WHERE id = '00000000-0000-4000-a000-0000000000a1'$$,
  'P0001', NULL, 'gatilho prevent_self_admin_elevation continua bloqueando autopromoção');
SELECT is(pg_temp.s2_scan(), '', 'responsável: nenhuma tabela/view falha por permissão de função');
RESET ROLE;

-- ── 7. authenticated: coordenador (is_clinic_member / is_clinic_coordinator) ─
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a3","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM public.queue_entries), 1, 'coordenador lê a fila via is_clinic_member');
SELECT lives_ok($$UPDATE public.clinics SET name = 'Clínica QA S2 renomeada' WHERE id = '00000000-0000-4000-c000-0000000000c1'$$,
  'coordenador atualiza a clínica (is_clinic_coordinator + gatilhos de clinics)');
SELECT throws_ok($$UPDATE public.clinics SET clinic_plan = 'premium' WHERE id = '00000000-0000-4000-c000-0000000000c1'$$,
  'P0001', NULL, 'gatilho prevent_clinic_plan_self_change continua bloqueando troca de plano');
SELECT lives_ok($$INSERT INTO public.queue_entries (id, clinic_id, child_name, child_birthdate, responsavel_nome, responsavel_email, factor_a)
  VALUES ('00000000-0000-4000-d000-0000000000d2', '00000000-0000-4000-c000-0000000000c1', 'Criança QA 2', '2021-02-02',
          'Resp QA 2', 'qa-s2-fila2@example.test', '{"sem_servico_atual": true}')$$,
  'coordenador insere na fila (gatilhos de prioridade disparam)');
SELECT is(pg_temp.s2_scan(), '', 'coordenador: nenhuma tabela/view falha por permissão de função');
RESET ROLE;

SELECT isnt((SELECT priority_tier FROM public.queue_entries WHERE id = '00000000-0000-4000-d000-0000000000d2'), NULL,
  'calculate_queue_priority calculou a prioridade');
SELECT is((SELECT count(*)::int FROM public.queue_history WHERE entry_id = '00000000-0000-4000-d000-0000000000d2'), 1,
  'record_queue_priority_history gravou o histórico');

-- ── 8. service_role (formulário público da fila) e dono (pg_cron) ───────────
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT lives_ok($$INSERT INTO public.queue_entries (clinic_id, child_name, child_birthdate, responsavel_nome, responsavel_email)
  VALUES ('00000000-0000-4000-c000-0000000000c1', 'Criança QA pública', '2022-03-03', 'Resp QA 3', 'qa-s2-fila3@example.test')$$,
  'formulário público (service_role) grava na fila com os gatilhos');
SELECT lives_ok($$SELECT public.schedule_agenda_notifications()$$, 'service_role executa o agendador');
RESET ROLE;
SELECT lives_ok($$SELECT public.schedule_agenda_notifications()$$, 'dono (pg_cron) executa o agendador');

SELECT * FROM finish();
ROLLBACK;
