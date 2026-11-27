-- ============================================================================
-- Testes de isolamento entre clínicas no banco (pgTAP) · M7
-- Mesmo com service_role (ignora RLS), o banco precisa recusar ligar um
-- registro da clínica A a fila/paciente/sala da clínica B.
-- Só dados fictícios "QA". Nunca rodar contra produção.
-- ============================================================================
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(12);

-- ── Fixtures: clínica A e clínica B ─────────────────────────────────────────
SET LOCAL session_replication_role = replica;
INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-4000-a000-00000000000a', 'qa-coord-a@example.test'),
  ('10000000-0000-4000-a000-00000000000b', 'qa-coord-b@example.test');
INSERT INTO public.clinics (id, name, owner_id) VALUES
  ('20000000-0000-4000-a000-00000000000a', 'Clínica QA A', '10000000-0000-4000-a000-00000000000a'),
  ('20000000-0000-4000-a000-00000000000b', 'Clínica QA B', '10000000-0000-4000-a000-00000000000b');
INSERT INTO public.queue_entries (id, clinic_id, child_name, child_birthdate, responsavel_nome, responsavel_email) VALUES
  ('30000000-0000-4000-a000-00000000000a', '20000000-0000-4000-a000-00000000000a', 'Criança QA A', '2020-01-01', 'Resp QA A', 'qa-a@example.test'),
  ('30000000-0000-4000-a000-00000000000b', '20000000-0000-4000-a000-00000000000b', 'Criança QA B', '2020-01-01', 'Resp QA B', 'qa-b@example.test');
INSERT INTO public.patient_profiles (id, clinic_id, queue_entry_id, child_full_name, child_birthdate) VALUES
  ('40000000-0000-4000-a000-00000000000a', '20000000-0000-4000-a000-00000000000a', '30000000-0000-4000-a000-00000000000a', 'Criança QA A', '2020-01-01'),
  ('40000000-0000-4000-a000-00000000000b', '20000000-0000-4000-a000-00000000000b', '30000000-0000-4000-a000-00000000000b', 'Criança QA B', '2020-01-01');
INSERT INTO public.clinic_rooms (id, clinic_id, name) VALUES
  ('50000000-0000-4000-a000-00000000000a', '20000000-0000-4000-a000-00000000000a', 'Sala QA A'),
  ('50000000-0000-4000-a000-00000000000b', '20000000-0000-4000-a000-00000000000b', 'Sala QA B');
INSERT INTO public.clinic_groups (id, clinic_id, name, therapist_user_id, room_id, day_of_week, start_time) VALUES
  ('60000000-0000-4000-a000-00000000000a', '20000000-0000-4000-a000-00000000000a', 'Grupo QA A',
   '10000000-0000-4000-a000-00000000000a', '50000000-0000-4000-a000-00000000000a', 1, '09:00');
SET LOCAL session_replication_role = origin;

-- Executa como service_role (o papel das ServerFns): RLS não protege aqui.
SET LOCAL ROLE service_role;

-- ── Ligações cruzadas: devem falhar ──────────────────────────────────────────
SELECT throws_ok($$
  INSERT INTO public.evaluation_reports (clinic_id, queue_entry_id, therapist_user_id)
  VALUES ('20000000-0000-4000-a000-00000000000a', '30000000-0000-4000-a000-00000000000b', '10000000-0000-4000-a000-00000000000a')
$$, '42501'::char(5), NULL::text, '#14: relatório da clínica A não aponta para fila da clínica B');

SELECT throws_ok($$
  INSERT INTO public.clinic_form_tokens (clinic_id, form_type, queue_entry_id, created_by)
  VALUES ('20000000-0000-4000-a000-00000000000a', 'form3_cadastro', '30000000-0000-4000-a000-00000000000b', '10000000-0000-4000-a000-00000000000a')
$$, '42501'::char(5), NULL::text, '#11: link público da clínica A não carrega fila da clínica B');

SELECT throws_ok($$
  INSERT INTO public.insurance_authorizations (clinic_id, patient_profile_id, insurance_plan, authorization_number,
    valid_from, valid_until, sessions_authorized, created_by)
  VALUES ('20000000-0000-4000-a000-00000000000a', '40000000-0000-4000-a000-00000000000b', 'Plano QA', 'QA-1',
    '2026-01-01', '2026-12-31', 10, '10000000-0000-4000-a000-00000000000a')
$$, '42501'::char(5), NULL::text, '#15: autorização da clínica A não aponta para paciente da clínica B');

SELECT throws_ok($$
  INSERT INTO public.clinic_payment_records (clinic_id, patient_profile_id, payment_type, reference_month)
  VALUES ('20000000-0000-4000-a000-00000000000a', '40000000-0000-4000-a000-00000000000b', 'particular', '2026-11-01')
$$, '42501'::char(5), NULL::text, '#15: pagamento da clínica A não aponta para paciente da clínica B');

SELECT throws_ok($$
  INSERT INTO public.clinic_group_members (clinic_group_id, patient_profile_id)
  VALUES ('60000000-0000-4000-a000-00000000000a', '40000000-0000-4000-a000-00000000000b')
$$, '42501'::char(5), NULL::text, '#13: grupo da clínica A não recebe paciente da clínica B');

SELECT throws_ok($$
  INSERT INTO public.clinic_recurring_schedules (clinic_id, queue_entry_id, therapist_user_id, room_id, patient_name, day_of_week, start_time, starts_on)
  VALUES ('20000000-0000-4000-a000-00000000000a', '30000000-0000-4000-a000-00000000000b', '10000000-0000-4000-a000-00000000000a',
    '50000000-0000-4000-a000-00000000000a', 'QA', 1, '10:00', '2026-12-01')
$$, '42501'::char(5), NULL::text, '#31: agenda da clínica A não aponta para fila da clínica B');

SELECT throws_ok($$
  INSERT INTO public.clinic_recurring_schedules (clinic_id, queue_entry_id, therapist_user_id, room_id, patient_name, day_of_week, start_time, starts_on)
  VALUES ('20000000-0000-4000-a000-00000000000a', NULL, '10000000-0000-4000-a000-00000000000a',
    '50000000-0000-4000-a000-00000000000b', 'QA', 1, '11:00', '2026-12-01')
$$, '42501'::char(5), NULL::text, 'agenda da clínica A não usa sala da clínica B');

SELECT throws_ok($$
  UPDATE public.patient_profiles SET queue_entry_id = '30000000-0000-4000-a000-00000000000b'
  WHERE id = '40000000-0000-4000-a000-00000000000a'
$$, '42501'::char(5), NULL::text, 'perfil da clínica A não passa a apontar para fila da clínica B');

-- ── Mesma clínica: continua funcionando ─────────────────────────────────────
SELECT lives_ok($$
  INSERT INTO public.evaluation_reports (clinic_id, queue_entry_id, therapist_user_id)
  VALUES ('20000000-0000-4000-a000-00000000000a', '30000000-0000-4000-a000-00000000000a', '10000000-0000-4000-a000-00000000000a')
$$, 'relatório da clínica A com fila da clínica A');

SELECT lives_ok($$
  INSERT INTO public.insurance_authorizations (clinic_id, patient_profile_id, insurance_plan, authorization_number,
    valid_from, valid_until, sessions_authorized, created_by)
  VALUES ('20000000-0000-4000-a000-00000000000a', '40000000-0000-4000-a000-00000000000a', 'Plano QA', 'QA-2',
    '2026-01-01', '2026-12-31', 10, '10000000-0000-4000-a000-00000000000a')
$$, 'autorização da clínica A para paciente da clínica A');

SELECT lives_ok($$
  INSERT INTO public.clinic_group_members (clinic_group_id, patient_profile_id)
  VALUES ('60000000-0000-4000-a000-00000000000a', '40000000-0000-4000-a000-00000000000a')
$$, 'grupo da clínica A com paciente da clínica A');

SELECT lives_ok($$
  INSERT INTO public.clinic_form_tokens (clinic_id, form_type, queue_entry_id, created_by)
  VALUES ('20000000-0000-4000-a000-00000000000a', 'form2_horario', '30000000-0000-4000-a000-00000000000a', '10000000-0000-4000-a000-00000000000a')
$$, 'link da clínica A para fila da clínica A');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
