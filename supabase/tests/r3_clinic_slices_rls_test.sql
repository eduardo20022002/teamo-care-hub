-- ============================================================================
-- R3-51 · pgTAP · Isolamento entre clínicas e entre papéis (fatias 1 e 2)
-- Roda em transação com ROLLBACK: nada fica gravado. Só dados fictícios QA.
-- Nunca rodar contra produção.
--   psql "$DEV_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/r3_clinic_slices_rls_test.sql
-- ============================================================================
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(67);

-- ── Fixtures ────────────────────────────────────────────────────────────────
SET LOCAL session_replication_role = replica;   -- só para auth.users/children (gatilhos do Auth)
INSERT INTO auth.users (id, email) VALUES
  ('11111111-0000-4000-a000-000000000001', 'qa-r3-coord-a@example.test'),
  ('11111111-0000-4000-a000-000000000002', 'qa-r3-recep-a@example.test'),
  ('11111111-0000-4000-a000-000000000003', 'qa-r3-fono-a@example.test'),
  ('11111111-0000-4000-a000-000000000004', 'qa-r3-at-a@example.test'),
  ('11111111-0000-4000-a000-000000000005', 'qa-r3-at2-a@example.test'),
  ('11111111-0000-4000-a000-000000000006', 'qa-r3-fat-a@example.test'),
  ('11111111-0000-4000-a000-000000000007', 'qa-r3-sup-a@example.test'),
  ('11111111-0000-4000-a000-000000000011', 'qa-r3-coord-b@example.test'),
  ('11111111-0000-4000-a000-000000000021', 'qa-r3-familia-a@example.test'),
  ('11111111-0000-4000-a000-000000000022', 'qa-r3-familia-x@example.test');
INSERT INTO public.children (id, user_id, name, birth_date, created_by_type) VALUES
  ('44444444-0000-4000-a000-0000000000a1', '11111111-0000-4000-a000-000000000021', 'Criança QA R3', '2021-03-01', 'parent'),
  ('44444444-0000-4000-a000-0000000000f1', '11111111-0000-4000-a000-000000000022', 'Criança QA X',  '2020-05-01', 'parent');
SET LOCAL session_replication_role = origin;

INSERT INTO public.consent_terms (kind, version, text_sha256, published_at)
VALUES ('vinculo_clinica', 'qa-r3', repeat('a', 64), now());

INSERT INTO public.clinics (id, name, owner_id) VALUES
  ('22222222-0000-4000-a000-00000000000a', 'Clínica QA R3 A', '11111111-0000-4000-a000-000000000001'),
  ('22222222-0000-4000-a000-00000000000b', 'Clínica QA R3 B', '11111111-0000-4000-a000-000000000011');
INSERT INTO public.clinic_members (clinic_id, user_id, role, specialty, joined_at) VALUES
  ('22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000001', 'coordinator',  NULL,   now()),
  ('22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000002', 'receptionist', NULL,   now()),
  ('22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000003', 'therapist',    'fono', now()),
  ('22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000004', 'at',           'aba',  now()),
  ('22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000005', 'at',           'aba',  now()),
  ('22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000006', 'billing',      NULL,   now()),
  ('22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000007', 'supervisor',   'aba',  now()),
  ('22222222-0000-4000-a000-00000000000b', '11111111-0000-4000-a000-000000000011', 'coordinator',  NULL,   now());
INSERT INTO public.clinic_rooms (id, clinic_id, name) VALUES
  ('55555555-0000-4000-a000-00000000000a', '22222222-0000-4000-a000-00000000000a', 'Sala QA A'),
  ('55555555-0000-4000-a000-00000000000b', '22222222-0000-4000-a000-00000000000b', 'Sala QA B');
INSERT INTO public.patient_profiles (id, clinic_id, child_full_name, child_birthdate, payer_type, cid, source) VALUES
  ('33333333-0000-4000-a000-0000000000a1', '22222222-0000-4000-a000-00000000000a', 'Paciente QA A1', '2021-03-01', 'convenio',   'F84.0', 'manual'),
  ('33333333-0000-4000-a000-0000000000a2', '22222222-0000-4000-a000-00000000000a', 'Paciente QA A2', '2020-01-01', 'particular', NULL,    'manual'),
  ('33333333-0000-4000-a000-0000000000b1', '22222222-0000-4000-a000-00000000000b', 'Paciente QA B1', '2019-01-01', 'particular', NULL,    'manual');
INSERT INTO public.patient_guardians (clinic_id, patient_id, full_name, relationship, email, cpf, is_legal_guardian) VALUES
  ('22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1', 'Responsável QA A1', 'mae', 'qa-r3-familia-a@example.test', '00000000191', true);
INSERT INTO public.patient_care_team (clinic_id, patient_id, member_user_id, care_role, specialty) VALUES
  ('22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1', '11111111-0000-4000-a000-000000000004', 'at',         'aba'),
  ('22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1', '11111111-0000-4000-a000-000000000003', 'terapeuta',  'fono'),
  ('22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1', '11111111-0000-4000-a000-000000000007', 'supervisor', 'aba');
INSERT INTO public.patient_coverages (id, clinic_id, patient_id, insurer_name, card_number, card_valid_until) VALUES
  ('77777777-0000-4000-a000-000000000001', '22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1',
   'Saúde Alfa QA', 'QA000123', current_date + 365);
INSERT INTO public.insurance_authorizations (id, clinic_id, patient_profile_id, coverage_id, insurance_plan, authorization_number,
  valid_from, valid_until, sessions_authorized, status, specialty, created_by) VALUES
  ('88888888-0000-4000-a000-000000000001', '22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1',
   '77777777-0000-4000-a000-000000000001', 'Saúde Alfa QA', 'QA-R3-0001', current_date - 30, current_date + 60, 2, 'ativa', 'aba',
   '11111111-0000-4000-a000-000000000001');
INSERT INTO public.clinic_sessions (id, clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
  session_date, start_time, status, insurance_authorization_id, actual_start, actual_end) VALUES
  ('66666666-0000-4000-a000-000000000001', '22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000004',
   '55555555-0000-4000-a000-00000000000a', 'Paciente QA A1', '33333333-0000-4000-a000-0000000000a1', 'aba',
   current_date - 1, '09:00', 'realizada', '88888888-0000-4000-a000-000000000001', now() - interval '25 hours', now() - interval '24 hours'),
  ('66666666-0000-4000-a000-000000000002', '22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000004',
   '55555555-0000-4000-a000-00000000000a', 'Paciente QA A1', '33333333-0000-4000-a000-0000000000a1', 'aba',
   current_date + 1, '09:00', 'agendada', '88888888-0000-4000-a000-000000000001', NULL, NULL),
  ('66666666-0000-4000-a000-000000000003', '22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000005',
   '55555555-0000-4000-a000-00000000000a', 'Paciente QA A2', '33333333-0000-4000-a000-0000000000a2', 'aba',
   current_date + 1, '10:00', 'agendada', NULL, NULL, NULL);
INSERT INTO public.clinic_patient_goals (id, clinic_id, patient_id, area, title, procedure_type, mastery_criterion) VALUES
  ('aaaaaaaa-0000-4000-a000-000000000001', '22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1',
   'aba', 'Pedir item desejado com 1 palavra', 'tentativa_discreta', '{"tipo":"percentual","valor":80,"sessoes_consecutivas":3}');
INSERT INTO public.aba_targets (id, clinic_id, goal_id, patient_id, description, phase) VALUES
  ('bbbbbbbb-0000-4000-a000-000000000001', '22222222-0000-4000-a000-00000000000a', 'aaaaaaaa-0000-4000-a000-000000000001',
   '33333333-0000-4000-a000-0000000000a1', 'Água', 'ensino');
INSERT INTO public.clinic_session_records (id, clinic_id, session_id, patient_id, author_user_id, area, status, signed_at, team_note) VALUES
  ('99999999-0000-4000-a000-000000000001', '22222222-0000-4000-a000-00000000000a', '66666666-0000-4000-a000-000000000001',
   '33333333-0000-4000-a000-0000000000a1', '11111111-0000-4000-a000-000000000004', 'aba', 'assinado', now(), 'QA assinado'),
  ('99999999-0000-4000-a000-000000000002', '22222222-0000-4000-a000-00000000000a', '66666666-0000-4000-a000-000000000002',
   '33333333-0000-4000-a000-0000000000a1', '11111111-0000-4000-a000-000000000004', 'aba', 'rascunho', NULL, 'QA rascunho');
INSERT INTO public.clinic_session_restricted_notes (record_id, clinic_id, author_user_id, note) VALUES
  ('99999999-0000-4000-a000-000000000002', '22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000004', 'QA restrita');
INSERT INTO public.patient_link_invites (id, clinic_id, patient_id, guardian_id, email_normalized, token_sha256, expires_at, created_by) VALUES
  ('cccccccc-0000-4000-a000-000000000001', '22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1',
   (SELECT id FROM public.patient_guardians WHERE email = 'qa-r3-familia-a@example.test'),
   'qa-r3-familia-a@example.test', repeat('b', 64), now() + interval '7 days', '11111111-0000-4000-a000-000000000001');

-- ── Guardas de schema ───────────────────────────────────────────────────────
SELECT is((SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity), 0,
  'toda tabela pública tem RLS ligado');
SELECT is((SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND 'public' = ANY (roles)), 0,
  'nenhuma policy para PUBLIC');
SELECT is((SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.prosecdef AND has_function_privilege('anon', p.oid, 'EXECUTE')), 0,
  'nenhuma função SECURITY DEFINER executável por anon');
SELECT is((SELECT count(*)::int FROM unnest(ARRAY['patient_guardians','patient_care_team','patient_link_invites',
            'patient_child_links','clinic_attendance_policies','clinic_session_status_history','patient_coverages',
            'prompt_scales','clinic_patient_goals','aba_targets','clinic_session_records','clinic_session_restricted_notes',
            'session_goal_results','aba_trials','session_attendance_signatures','clinic_check_runs','clinic_check_findings',
            'insurance_authorization_balance','clinic_billing_check','clinic_session_family_notes','clinic_alerts',
            'medical_referrals','session_behavior_events','clinic_session_records_current']) t
            WHERE has_table_privilege('anon', 'public.' || t, 'SELECT')), 0,
  'anon não lê nenhuma tabela/view nova');

-- ── Isolamento entre clínicas: coordenação da clínica B ─────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000011","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM patient_profiles WHERE clinic_id = '22222222-0000-4000-a000-00000000000a'), 0, 'B: 0 pacientes da A');
SELECT is((SELECT count(*)::int FROM clinic_sessions WHERE clinic_id = '22222222-0000-4000-a000-00000000000a'), 0, 'B: 0 sessões da A');
SELECT is((SELECT count(*)::int FROM insurance_authorizations WHERE clinic_id = '22222222-0000-4000-a000-00000000000a'), 0, 'B: 0 autorizações da A');
SELECT is((SELECT count(*)::int FROM insurance_authorization_balance WHERE clinic_id = '22222222-0000-4000-a000-00000000000a'), 0, 'B: 0 saldos da A');
SELECT is((SELECT count(*)::int FROM clinic_session_records WHERE clinic_id = '22222222-0000-4000-a000-00000000000a'), 0, 'B: 0 registros da A');
SELECT is((SELECT count(*)::int FROM patient_guardians WHERE clinic_id = '22222222-0000-4000-a000-00000000000a'), 0, 'B: 0 responsáveis da A');
SELECT is((SELECT count(*)::int FROM patient_care_team WHERE clinic_id = '22222222-0000-4000-a000-00000000000a'), 0, 'B: 0 equipe da A');
SELECT is((SELECT count(*)::int FROM clinic_billing_check WHERE clinic_id = '22222222-0000-4000-a000-00000000000a'), 0, 'B: 0 conferência da A');
SELECT throws_ok($$ INSERT INTO patient_profiles (clinic_id, child_full_name, child_birthdate)
  VALUES ('22222222-0000-4000-a000-00000000000a', 'Invasor QA', '2020-01-01') $$, '42501', NULL, 'B não cadastra paciente na A');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT throws_ok($$ INSERT INTO clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, session_date, start_time)
  VALUES ('22222222-0000-4000-a000-00000000000b', '11111111-0000-4000-a000-000000000011', '55555555-0000-4000-a000-00000000000b',
          'QA', '33333333-0000-4000-a000-0000000000a1', current_date + 2, '08:00') $$, '42501', NULL,
  'mesmo com service_role: sessão da B não aponta para paciente da A');
SELECT throws_ok($$ INSERT INTO clinic_session_records (clinic_id, patient_id, author_user_id, area)
  VALUES ('22222222-0000-4000-a000-00000000000b', '33333333-0000-4000-a000-0000000000a1', '11111111-0000-4000-a000-000000000011', 'aba') $$,
  '42501', NULL, 'mesmo com service_role: registro da B não aponta para paciente da A');
SELECT throws_ok($$ INSERT INTO patient_care_team (clinic_id, patient_id, member_user_id, care_role)
  VALUES ('22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1', '11111111-0000-4000-a000-000000000011', 'terapeuta') $$,
  '42501', NULL, 'profissional da B não entra na equipe de paciente da A');
RESET ROLE;

-- ── Recepção ────────────────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000002","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM patient_profiles), 2, 'recepção vê os 2 pacientes da clínica');
SELECT is((SELECT count(*)::int FROM clinic_session_records), 0, 'recepção não lê registro clínico');
SELECT is((SELECT count(*)::int FROM clinic_patient_goals), 0, 'recepção não lê metas');
SELECT is((SELECT count(*)::int FROM clinic_billing_check), 0, 'recepção não vê conferência');
SELECT throws_ok($$ SELECT cpf FROM patient_guardians $$, '42501', NULL, 'CPF do responsável não sai para o cliente');
SELECT lives_ok($$ SELECT full_name, phone FROM patient_guardians $$, 'recepção lê nome e contato do responsável');
WITH u AS (UPDATE clinic_members SET role = 'coordinator'
            WHERE user_id = '11111111-0000-4000-a000-000000000002' RETURNING 1)
SELECT is(count(*)::int, 0, 'A3: recepção não se promove a coordenação') FROM u;
RESET ROLE;

-- ── Coordenação ─────────────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000001","role":"authenticated"}', true);
SELECT throws_ok($$ UPDATE clinic_members SET role = 'therapist' WHERE user_id = '11111111-0000-4000-a000-000000000001' $$,
  '42501', NULL, 'coordenação não altera o próprio papel');
SELECT is((SELECT count(*)::int FROM clinic_session_restricted_notes), 0, 'coordenação não lê observação restrita de outro autor');
SELECT is((SELECT count(*)::int FROM clinic_session_records), 1, 'coordenação lê o registro assinado, não o rascunho alheio');
RESET ROLE;

-- ── Faturamento ─────────────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000006","role":"authenticated"}', true);
SELECT is((SELECT sessions_remaining::int FROM insurance_authorization_balance
            WHERE authorization_id = '88888888-0000-4000-a000-000000000001'), 1, 'faturamento vê saldo: 2 autorizadas - 1 realizada = 1');
SELECT is((SELECT count(*)::int FROM clinic_session_records), 0, 'faturamento não lê registro clínico');
SELECT ok(EXISTS (SELECT 1 FROM clinic_billing_check WHERE session_id = '66666666-0000-4000-a000-000000000001' AND rule_id = 'V12'),
  'conferência aponta V12 (presença sem assinatura) para o faturamento');
SELECT ok(NOT EXISTS (SELECT 1 FROM clinic_billing_check WHERE session_id = '66666666-0000-4000-a000-000000000001' AND rule_id = 'V11'),
  'V11 não dispara: há evolução assinada e horário real');
RESET ROLE;

-- ── AT da equipe do paciente ────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000004","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM patient_profiles), 1, 'AT vê só o paciente da sua equipe');
SELECT is((SELECT count(*)::int FROM clinic_sessions), 2, 'AT vê só as sessões dele/do paciente da equipe');
SELECT is((SELECT count(*)::int FROM clinic_session_restricted_notes), 1, 'autor lê a própria observação restrita');
SELECT lives_ok($$ INSERT INTO aba_trials (clinic_id, record_id, target_id, trial_index, response, prompt_level)
  VALUES ('22222222-0000-4000-a000-00000000000a', '99999999-0000-4000-a000-000000000002', 'bbbbbbbb-0000-4000-a000-000000000001', 1, 'correta', 'independente') $$,
  'AT registra tentativa no rascunho');
SELECT throws_ok($$ INSERT INTO aba_trials (clinic_id, record_id, target_id, trial_index, response)
  VALUES ('22222222-0000-4000-a000-00000000000a', '99999999-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-a000-000000000001', 1, 'correta') $$,
  '42501', NULL, 'tentativa em registro assinado é recusada');
SELECT throws_ok($$ UPDATE clinic_session_records SET status = 'assinado', signed_at = now()
  WHERE id = '99999999-0000-4000-a000-000000000002' $$, '42501', NULL, 'AT não assina direto pelo cliente (assinatura é ServerFn)');
SELECT throws_ok($$ UPDATE clinic_sessions SET session_date = session_date + 7
  WHERE id = '66666666-0000-4000-a000-000000000002' $$, '42501', NULL, 'AT não remarca sessão (só presença)');
WITH u AS (UPDATE clinic_sessions SET notes = 'QA' WHERE id = '66666666-0000-4000-a000-000000000003' RETURNING 1)
SELECT is(count(*)::int, 0, 'AT não altera sessão de outro profissional') FROM u;
RESET ROLE;

-- ── AT fora da equipe ───────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000005","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM clinic_sessions), 1, 'AT 2 vê só a própria sessão');
SELECT is((SELECT count(*)::int FROM clinic_session_records), 0, 'AT 2 não lê registro de paciente fora da equipe');
SELECT throws_ok($$ INSERT INTO clinic_session_records (clinic_id, patient_id, author_user_id, area)
  VALUES ('22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1', '11111111-0000-4000-a000-000000000005', 'aba') $$,
  '42501', NULL, 'AT 2 não cria registro para paciente fora da equipe');
RESET ROLE;

-- ── Fono e supervisor da equipe ─────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000003","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM clinic_session_records), 1, 'fono da equipe lê o registro assinado (visibilidade equipe), não o rascunho');
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000007","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM aba_targets), 1, 'supervisor da equipe lê os alvos ABA');
RESET ROLE;

-- ── Família ─────────────────────────────────────────────────────────────────
SET LOCAL ROLE service_role;
SELECT throws_ok($$ SELECT accept_patient_link_invite(repeat('b',64), '11111111-0000-4000-a000-000000000022',
  'qa-r3-familia-x@example.test', '44444444-0000-4000-a000-0000000000f1', 'qa-r3', repeat('a',64), '[{"purpose":"vinculo_clinica","granted":true}]'::jsonb, true, NULL, NULL) $$,
  '42501', NULL, 'convite aberto por outro e-mail falha');
SELECT throws_ok($$ SELECT accept_patient_link_invite(repeat('b',64), '11111111-0000-4000-a000-000000000021',
  'qa-r3-familia-a@example.test', '44444444-0000-4000-a000-0000000000f1', 'qa-r3', repeat('a',64), '[{"purpose":"vinculo_clinica","granted":true}]'::jsonb, true, NULL, NULL) $$,
  '42501', NULL, 'só o dono da criança vincula');
SELECT lives_ok($$ SELECT accept_patient_link_invite(repeat('b',64), '11111111-0000-4000-a000-000000000021',
  ' QA-R3-Familia-A@example.test ', '44444444-0000-4000-a000-0000000000a1', 'qa-r3', repeat('a',64), '[{"purpose":"vinculo_clinica","granted":true}]'::jsonb, true, NULL, NULL) $$,
  'responsável aceita o convite com o e-mail certo');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000021","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM patient_child_links WHERE status = 'ativo'), 1, 'família vê o próprio vínculo');
SELECT is((SELECT count(*)::int FROM patient_profiles) + (SELECT count(*)::int FROM clinic_sessions), 0,
  'família não lê tabelas da clínica direto (só pela ServerFn, campos mínimos)');
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000022","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM patient_child_links), 0, 'outra família não vê o vínculo');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT lives_ok($$ SELECT revoke_patient_link((SELECT id FROM patient_child_links WHERE child_id = '44444444-0000-4000-a000-0000000000a1'),
  '11111111-0000-4000-a000-000000000021', 'QA revogação') $$, 'família revoga o vínculo');
RESET ROLE;
SELECT is((SELECT array_agg(granted ORDER BY seq) FROM consent_records
            WHERE child_id = '44444444-0000-4000-a000-0000000000a1' AND purpose = 'vinculo_clinica'), ARRAY[true, false],
  'livro de consentimento guarda o aceite e a revogação');

-- ── Saldo, estorno, histórico e motivo de falta ─────────────────────────────
SELECT throws_ok($$ UPDATE clinic_sessions SET status = 'falta_justificada' WHERE id = '66666666-0000-4000-a000-000000000001' $$,
  '23514', NULL, 'falta exige motivo');
UPDATE clinic_sessions SET status = 'falta_justificada', absence_reason_code = 'doenca', absence_notified_by = 'familia'
 WHERE id = '66666666-0000-4000-a000-000000000001';
SELECT is((SELECT sessions_remaining::int FROM insurance_authorization_balance WHERE authorization_id = '88888888-0000-4000-a000-000000000001'), 2,
  'realizada -> falta devolve o saldo');
SELECT is((SELECT sessions_used::int FROM insurance_authorizations WHERE id = '88888888-0000-4000-a000-000000000001'), 0,
  'contador legado sessions_used acompanha o estorno');
SELECT is((SELECT array_agg(to_status ORDER BY id) FROM clinic_session_status_history
            WHERE session_id = '66666666-0000-4000-a000-000000000001'), ARRAY['realizada','falta_justificada'],
  'histórico guarda realizada e depois falta, sem sobrescrever');
SELECT throws_ok($$ DELETE FROM clinic_session_status_history $$, '42501', NULL, 'histórico de status é somente inclusão');
SELECT throws_ok($$ UPDATE clinic_session_records SET team_note = 'editado' WHERE id = '99999999-0000-4000-a000-000000000001' $$,
  '42501', NULL, 'registro assinado não muda nem pelo dono do banco (só retificação)');

-- ── Alinhamento PRD 50 / spec 52 ────────────────────────────────────────────
SELECT set_config('request.jwt.claims', '', true);  -- volta a agir como servidor
SELECT throws_ok($$ INSERT INTO clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, session_date, start_time)
  VALUES ('22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000003', '55555555-0000-4000-a000-00000000000a',
          'QA', '33333333-0000-4000-a000-0000000000a2', current_date + 1, '09:00') $$, '23505', NULL, 'conflito de sala bloqueia');
SELECT throws_ok($$ INSERT INTO clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, session_date, start_time, location)
  VALUES ('22222222-0000-4000-a000-00000000000a', '11111111-0000-4000-a000-000000000003', NULL,
          'QA', '33333333-0000-4000-a000-0000000000a1', current_date + 1, '09:00', 'domicilio') $$, '23505', NULL, 'conflito da criança bloqueia');
SELECT throws_ok($$ UPDATE clinic_sessions SET coverage_status = 'sem_cobertura' WHERE id = '66666666-0000-4000-a000-000000000003' $$,
  '23514', NULL, 'sem cobertura exige motivo (A5)');
SELECT throws_ok($$ UPDATE clinic_sessions SET coverage_status = 'particular' WHERE id = '66666666-0000-4000-a000-000000000003' $$,
  '23514', NULL, 'particular exige aceite registrado do responsável');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000006","role":"authenticated"}', true);
SELECT throws_ok($$ SELECT password FROM insurance_authorizations $$, '42501', NULL, 'senha da guia não sai para o cliente (só ServerFn auditada)');
SELECT set_config('request.jwt.claims', '{"sub":"11111111-0000-4000-a000-000000000005","role":"authenticated"}', true);
SELECT throws_ok($$ INSERT INTO clinic_session_family_notes (clinic_id, session_id, author_user_id, body)
  VALUES ('22222222-0000-4000-a000-00000000000a', '66666666-0000-4000-a000-000000000002', '11111111-0000-4000-a000-000000000005', 'QA') $$,
  '42501', NULL, 'recado só por quem atendeu, em sessão realizada');
RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);
SELECT lives_ok($$ INSERT INTO clinic_alerts (clinic_id, kind, authorization_id, milestone)
  VALUES ('22222222-0000-4000-a000-00000000000a', 'autorizacao_vencendo', '88888888-0000-4000-a000-000000000001', '15d')
  ON CONFLICT (clinic_id, dedupe_key) DO NOTHING $$, 'alerta gravado');
INSERT INTO clinic_alerts (clinic_id, kind, authorization_id, milestone)
  VALUES ('22222222-0000-4000-a000-00000000000a', 'autorizacao_vencendo', '88888888-0000-4000-a000-000000000001', '15d')
  ON CONFLICT (clinic_id, dedupe_key) DO NOTHING;
SELECT is((SELECT count(*)::int FROM clinic_alerts WHERE authorization_id = '88888888-0000-4000-a000-000000000001'), 1,
  'job de alertas é idempotente (sem duplicar)');
-- S4/110100: um convite aberto por (paciente, responsável).
SELECT throws_ok($$ INSERT INTO patient_link_invites (clinic_id, patient_id, guardian_id, email_normalized, token_sha256, expires_at, created_by)
  VALUES ('22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1', (SELECT id FROM public.patient_guardians WHERE email = 'qa-r3-familia-a@example.test'), 'qa-r3-familia-a@example.test', repeat('c',64),
          now() + interval '1 day', '11111111-0000-4000-a000-000000000001'),
         ('22222222-0000-4000-a000-00000000000a', '33333333-0000-4000-a000-0000000000a1', (SELECT id FROM public.patient_guardians WHERE email = 'qa-r3-familia-a@example.test'), 'qa-r3-familia-a@example.test', repeat('d',64),
          now() + interval '1 day', '11111111-0000-4000-a000-000000000001') $$, '23505', NULL, 'um convite aberto por paciente e responsável');
UPDATE clinic_sessions SET status = 'realizada', session_date = current_date + 90 WHERE id = '66666666-0000-4000-a000-000000000002';
SELECT is((SELECT sessions_done::int FROM insurance_authorization_balance WHERE authorization_id = '88888888-0000-4000-a000-000000000001'), 0,
  'sessão fora da validade não consome saldo');

SELECT * FROM finish();
ROLLBACK;
