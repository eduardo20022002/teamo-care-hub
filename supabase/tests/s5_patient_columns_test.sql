-- ============================================================================
-- S5 · colunas sensíveis do paciente e convite com responsável (pgTAP)
-- Só dados fictícios "QA". Roda em transação e desfaz tudo.
-- ============================================================================
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;
SELECT plan(9);

SET LOCAL session_replication_role = replica;
INSERT INTO auth.users (id, email) VALUES
  ('5f000000-0000-4000-a000-000000000001', 'qa-s5-coord@example.test'),
  ('5f000000-0000-4000-a000-000000000002', 'qa-s5-recep@example.test'),
  ('5f000000-0000-4000-a000-000000000003', 'qa-s5-fatura@example.test'),
  ('5f000000-0000-4000-a000-000000000004', 'qa-s5-coord-b@example.test');
INSERT INTO public.clinics (id, name, owner_id) VALUES
  ('5f100000-0000-4000-a000-00000000000a', 'Clínica QA S5 A', '5f000000-0000-4000-a000-000000000001'),
  ('5f100000-0000-4000-a000-00000000000b', 'Clínica QA S5 B', '5f000000-0000-4000-a000-000000000004');
INSERT INTO public.clinic_members (clinic_id, user_id, role, joined_at) VALUES
  ('5f100000-0000-4000-a000-00000000000a', '5f000000-0000-4000-a000-000000000001', 'coordinator', now()),
  ('5f100000-0000-4000-a000-00000000000a', '5f000000-0000-4000-a000-000000000002', 'receptionist', now()),
  ('5f100000-0000-4000-a000-00000000000a', '5f000000-0000-4000-a000-000000000003', 'billing', now()),
  ('5f100000-0000-4000-a000-00000000000b', '5f000000-0000-4000-a000-000000000004', 'coordinator', now());
INSERT INTO public.patient_profiles (id, clinic_id, child_full_name, child_birthdate, payer_type, source, cid, diagnosis_text) VALUES
  ('5f200000-0000-4000-a000-0000000000a1', '5f100000-0000-4000-a000-00000000000a', 'Paciente QA S5', '2021-01-01', 'particular', 'manual', 'F84.0', 'texto QA');
INSERT INTO public.patient_guardians (id, clinic_id, patient_id, full_name, relationship, email, is_legal_guardian) VALUES
  ('5f300000-0000-4000-a000-000000000001', '5f100000-0000-4000-a000-00000000000a', '5f200000-0000-4000-a000-0000000000a1', 'Mãe QA S5', 'mae', 'qa-s5-mae@example.test', true);
SET LOCAL session_replication_role = origin;

-- Recepção: vê o paciente, não vê CID, diagnóstico nem CPF.
SELECT set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-a000-000000000002","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM patient_profiles), 1, 'recepção lê a identificação do paciente');
SELECT throws_ok($$ SELECT cid FROM patient_profiles $$, '42501', NULL, 'recepção não lê CID pela API');
SELECT throws_ok($$ SELECT diagnosis_text FROM patient_profiles $$, '42501', NULL, 'recepção não lê diagnóstico pela API');
SELECT throws_ok($$ SELECT child_cpf FROM patient_profiles $$, '42501', NULL, 'recepção não lê CPF da criança pela API');
RESET ROLE;

-- Faturamento: idem.
SELECT set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-a000-000000000003","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT cid, diagnosis_text FROM patient_profiles $$, '42501', NULL, 'faturamento não lê CID nem diagnóstico pela API');
RESET ROLE;

-- Outra clínica: 0 linhas.
SELECT set_config('request.jwt.claims', '{"sub":"5f000000-0000-4000-a000-000000000004","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM patient_profiles WHERE clinic_id = '5f100000-0000-4000-a000-00000000000a'), 0, 'coordenação da B lê 0 pacientes da A');
RESET ROLE;

-- anon: nada.
SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT id FROM patient_profiles $$, '42501', NULL, 'anon sem SELECT em paciente');
RESET ROLE;

-- Convite: sempre com responsável, um aberto por responsável.
SELECT throws_ok($$ INSERT INTO patient_link_invites (clinic_id, patient_id, email_normalized, token_sha256, expires_at, created_by)
  VALUES ('5f100000-0000-4000-a000-00000000000a', '5f200000-0000-4000-a000-0000000000a1', 'qa-s5-mae@example.test', repeat('e',64),
          now() + interval '1 day', '5f000000-0000-4000-a000-000000000001') $$, '23514', NULL, 'convite sem responsável é recusado');
SELECT throws_ok($$ INSERT INTO patient_link_invites (clinic_id, patient_id, guardian_id, email_normalized, token_sha256, expires_at, created_by)
  VALUES ('5f100000-0000-4000-a000-00000000000a', '5f200000-0000-4000-a000-0000000000a1', '5f300000-0000-4000-a000-000000000001', 'qa-s5-mae@example.test', repeat('f',64),
          now() + interval '1 day', '5f000000-0000-4000-a000-000000000001'),
         ('5f100000-0000-4000-a000-00000000000a', '5f200000-0000-4000-a000-0000000000a1', '5f300000-0000-4000-a000-000000000001', 'qa-s5-mae@example.test', repeat('9',64),
          now() + interval '1 day', '5f000000-0000-4000-a000-000000000001') $$, '23505', NULL, 'um convite aberto por responsável');

SELECT * FROM finish();
ROLLBACK;
