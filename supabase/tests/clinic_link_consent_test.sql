-- ============================================================================
-- S4 · pgTAP · consentimento do vínculo família-clínica (A17) e guarda da
-- prova após exclusão da conta (crítica RC2 ao M7-07). Livro sem IP.
-- Transação com ROLLBACK. Só dados fictícios QA. Nunca rodar contra produção.
-- ============================================================================
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(43);

-- ── Fixtures ────────────────────────────────────────────────────────────────
SET LOCAL session_replication_role = replica;
INSERT INTO auth.users (id, email) VALUES
  ('5a000000-0000-4000-a000-000000000001', 'qa-s4-coord-a@example.test'),
  ('5a000000-0000-4000-a000-000000000002', 'qa-s4-coord-b@example.test'),
  ('5a000000-0000-4000-a000-000000000011', 'qa-s4-mae@example.test'),
  ('5a000000-0000-4000-a000-000000000012', 'qa-s4-pai@example.test'),
  ('5a000000-0000-4000-a000-000000000013', 'qa-s4-avo@example.test'),
  ('5a000000-0000-4000-a000-000000000014', 'qa-s4-estranho@example.test');
INSERT INTO public.children (id, user_id, name, birth_date, created_by_type) VALUES
  ('5c000000-0000-4000-a000-000000000011', '5a000000-0000-4000-a000-000000000011', 'Criança QA S4 (mãe)', '2021-03-01', 'parent'),
  ('5c000000-0000-4000-a000-000000000012', '5a000000-0000-4000-a000-000000000012', 'Criança QA S4 (pai)', '2021-03-01', 'parent'),
  ('5c000000-0000-4000-a000-000000000013', '5a000000-0000-4000-a000-000000000013', 'Criança QA S4 (avó)', '2021-03-01', 'parent');
SET LOCAL session_replication_role = origin;

INSERT INTO public.clinics (id, name, owner_id) VALUES
  ('5b000000-0000-4000-a000-00000000000a', 'Clínica QA S4 A', '5a000000-0000-4000-a000-000000000001'),
  ('5b000000-0000-4000-a000-00000000000b', 'Clínica QA S4 B', '5a000000-0000-4000-a000-000000000002');
INSERT INTO public.clinic_members (clinic_id, user_id, role, joined_at) VALUES
  ('5b000000-0000-4000-a000-00000000000a', '5a000000-0000-4000-a000-000000000001', 'coordinator', now()),
  ('5b000000-0000-4000-a000-00000000000b', '5a000000-0000-4000-a000-000000000002', 'coordinator', now());
INSERT INTO public.patient_profiles (id, clinic_id, child_full_name, child_birthdate, payer_type, source) VALUES
  ('5d000000-0000-4000-a000-0000000000a1', '5b000000-0000-4000-a000-00000000000a', 'Paciente QA S4', '2021-03-01', 'particular', 'manual');
INSERT INTO public.patient_guardians (id, clinic_id, patient_id, full_name, relationship, email, is_legal_guardian) VALUES
  ('5e000000-0000-4000-a000-000000000011', '5b000000-0000-4000-a000-00000000000a', '5d000000-0000-4000-a000-0000000000a1', 'Mãe QA',  'mae', 'qa-s4-mae@example.test', true),
  ('5e000000-0000-4000-a000-000000000012', '5b000000-0000-4000-a000-00000000000a', '5d000000-0000-4000-a000-0000000000a1', 'Pai QA',  'pai', 'qa-s4-pai@example.test', true),
  ('5e000000-0000-4000-a000-000000000013', '5b000000-0000-4000-a000-00000000000a', '5d000000-0000-4000-a000-0000000000a1', 'Avó QA',  'avo', 'qa-s4-avo@example.test', false);
INSERT INTO public.patient_link_invites (clinic_id, patient_id, guardian_id, email_normalized, token_sha256, expires_at, created_by) VALUES
  ('5b000000-0000-4000-a000-00000000000a', '5d000000-0000-4000-a000-0000000000a1', '5e000000-0000-4000-a000-000000000011', 'qa-s4-mae@example.test', repeat('1', 64), now() + interval '7 days', '5a000000-0000-4000-a000-000000000001'),
  ('5b000000-0000-4000-a000-00000000000a', '5d000000-0000-4000-a000-0000000000a1', '5e000000-0000-4000-a000-000000000012', 'qa-s4-pai@example.test', repeat('2', 64), now() + interval '7 days', '5a000000-0000-4000-a000-000000000001'),
  ('5b000000-0000-4000-a000-00000000000a', '5d000000-0000-4000-a000-0000000000a1', '5e000000-0000-4000-a000-000000000013', 'qa-s4-avo@example.test', repeat('3', 64), now() + interval '7 days', '5a000000-0000-4000-a000-000000000001');

CREATE TEMP TABLE s4 (k text PRIMARY KEY, v text) ON COMMIT DROP;
GRANT ALL ON s4 TO anon, authenticated, service_role;
INSERT INTO s4 VALUES ('sha', 'b8d3c5df20a91c4fa9902a1089886554aa766648b6524f64112dd1fddc39a769'),
                      ('ok', '[{"purpose":"vinculo_clinica","granted":true}]');

-- ── 1. Catálogo: sem IP, sem cascata, só servidor ───────────────────────────
SELECT hasnt_column('public', 'consent_records', 'ip_hash', 'livro de consentimento não tem coluna de IP');
SELECT is((SELECT count(*)::int FROM pg_proc WHERE proname IN ('_insert_parental_consent','create_child_with_parental_consent',
            'record_parental_consent','accept_patient_link_invite') AND pg_get_function_arguments(oid) ILIKE '%ip_hash%'), 0,
  'nenhuma função de consentimento recebe IP');
SELECT is((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'public.consent_records'::regclass AND contype = 'f'
            AND confrelid IN ('auth.users'::regclass, 'public.children'::regclass)), 0,
  'livro sem chave estrangeira para conta ou criança (não some em cascata)');
SELECT is((SELECT text_sha256 FROM consent_terms WHERE kind = 'vinculo_clinica' AND version = '2026-11-27.v1'),
  (SELECT v FROM s4 WHERE k = 'sha'), 'termo do vínculo publicado com o hash do texto do código');
SELECT ok(NOT has_function_privilege('authenticated',
  'public.accept_patient_link_invite(text,uuid,text,uuid,text,text,jsonb,boolean,text,text)', 'EXECUTE'), 'authenticated não aceita convite direto');
SELECT ok(NOT has_function_privilege('anon',
  'public.accept_patient_link_invite(text,uuid,text,uuid,text,text,jsonb,boolean,text,text)', 'EXECUTE'), 'anon não aceita convite');
SELECT ok(NOT has_function_privilege('authenticated',
  'public.record_clinic_link_consent(uuid,uuid,text,text,text,boolean,text,text)', 'EXECUTE'), 'authenticated não grava mudança de finalidade direto');
SELECT ok(NOT has_function_privilege('authenticated', 'public.purge_expired_consent_evidence()', 'EXECUTE'), 'authenticated não expurga prova');
SELECT ok(NOT has_function_privilege('service_role',
  'public._insert_clinic_link_consent(public.patient_child_links,uuid,text,text,text,boolean,text,text,text)', 'EXECUTE'),
  'nem service_role chama a gravação interna do vínculo');
SELECT ok(NOT has_table_privilege('authenticated', 'public.consent_evidence_holds', 'SELECT'), 'cliente não lê a guarda da prova');
SELECT ok(NOT has_function_privilege('anon', 'public.clinic_link_purpose_active(uuid,text)', 'EXECUTE'), 'anon não consulta finalidade do vínculo');

-- ── 2. Aceite ───────────────────────────────────────────────────────────────
SET LOCAL ROLE service_role;
SELECT throws_ok(format($$SELECT accept_patient_link_invite(repeat('1',64), '5a000000-0000-4000-a000-000000000014', 'qa-s4-estranho@example.test',
  '5c000000-0000-4000-a000-000000000011', '2026-11-27.v1', %L, %L::jsonb, true, null, null)$$, (SELECT v FROM s4 WHERE k='sha'), (SELECT v FROM s4 WHERE k='ok')),
  '42501', 'LINK_INVITE_OTHER_EMAIL', 'convite aberto por outro e-mail falha') ;
SELECT throws_ok(format($$SELECT accept_patient_link_invite(repeat('3',64), '5a000000-0000-4000-a000-000000000013', 'qa-s4-avo@example.test',
  '5c000000-0000-4000-a000-000000000013', '2026-11-27.v1', %L, %L::jsonb, true, null, null)$$, (SELECT v FROM s4 WHERE k='sha'), (SELECT v FROM s4 WHERE k='ok')),
  '42501', 'LINK_GUARDIAN_NOT_LEGAL', 'responsável que não é legal não cria vínculo');
SELECT throws_ok(format($$SELECT accept_patient_link_invite(repeat('1',64), '5a000000-0000-4000-a000-000000000011', 'qa-s4-mae@example.test',
  '5c000000-0000-4000-a000-000000000012', '2026-11-27.v1', %L, %L::jsonb, true, null, null)$$, (SELECT v FROM s4 WHERE k='sha'), (SELECT v FROM s4 WHERE k='ok')),
  '42501', 'LINK_NOT_CHILD_OWNER', 'só o dono da criança escolhe a criança');
SELECT throws_ok(format($$SELECT accept_patient_link_invite(repeat('1',64), '5a000000-0000-4000-a000-000000000011', 'qa-s4-mae@example.test',
  '5c000000-0000-4000-a000-000000000011', '2026-11-27.v1', %L, %L::jsonb, true, null, null)$$, repeat('f',64), (SELECT v FROM s4 WHERE k='ok')),
  '22023', 'CONSENT_TERM_INVALID', 'hash diferente do termo publicado não grava');
SELECT throws_ok(format($$SELECT accept_patient_link_invite(repeat('1',64), '5a000000-0000-4000-a000-000000000011', 'qa-s4-mae@example.test',
  '5c000000-0000-4000-a000-000000000011', '2026-11-27.v1', %L, '[{"purpose":"vinculo_clinica_plano","granted":true}]'::jsonb, true, null, null)$$,
  (SELECT v FROM s4 WHERE k='sha')), '22023', 'CONSENT_PURPOSES_REQUIRED', 'sem a caixa obrigatória não conecta');
SELECT throws_ok(format($$SELECT accept_patient_link_invite(repeat('1',64), '5a000000-0000-4000-a000-000000000011', 'qa-s4-mae@example.test',
  '5c000000-0000-4000-a000-000000000011', '2026-11-27.v1', %L, %L::jsonb, false, null, null)$$, (SELECT v FROM s4 WHERE k='sha'), (SELECT v FROM s4 WHERE k='ok')),
  '22023', 'CONSENT_GUARDIAN_REQUIRED', 'sem declaração de responsável não conecta');
SELECT lives_ok(format($$INSERT INTO s4 SELECT 'link_mae', accept_patient_link_invite(repeat('1',64), '5a000000-0000-4000-a000-000000000011', ' QA-S4-Mae@example.test ',
  '5c000000-0000-4000-a000-000000000011', '2026-11-27.v1', %L, %L::jsonb, true, 'email_confirmado_sessao:aal1', 'QA')::text$$,
  (SELECT v FROM s4 WHERE k='sha'), (SELECT v FROM s4 WHERE k='ok')), 'mãe aceita só a caixa 1');
SELECT is((SELECT count(*)::int FROM consent_records WHERE patient_link_id = (SELECT v FROM s4 WHERE k='link_mae')::uuid), 1,
  'UX52-T6-01: uma linha no livro, nenhuma finalidade opcional registrada');
SELECT is((SELECT clinic_id::text || '|' || clinic_name_snapshot || '|' || purpose || '|' || legal_basis FROM consent_records
            WHERE patient_link_id = (SELECT v FROM s4 WHERE k='link_mae')::uuid),
  '5b000000-0000-4000-a000-00000000000a|Clínica QA S4 A|vinculo_clinica|lgpd_art11_I_art14_par1', 'registro identifica a clínica, a finalidade e a base legal');
SELECT is((SELECT consent_record_id IS NOT NULL AND guardian_id = '5e000000-0000-4000-a000-000000000011' FROM patient_child_links
            WHERE id = (SELECT v FROM s4 WHERE k='link_mae')::uuid), true, 'vínculo aponta para o aceite e para o responsável legal');
SELECT throws_ok(format($$SELECT accept_patient_link_invite(repeat('1',64), '5a000000-0000-4000-a000-000000000011', 'qa-s4-mae@example.test',
  '5c000000-0000-4000-a000-000000000011', '2026-11-27.v1', %L, %L::jsonb, true, null, null)$$, (SELECT v FROM s4 WHERE k='sha'), (SELECT v FROM s4 WHERE k='ok')),
  '22023', 'LINK_INVITE_INVALID', 'convite é de uso único');
SELECT lives_ok(format($$INSERT INTO s4 SELECT 'link_pai', accept_patient_link_invite(repeat('2',64), '5a000000-0000-4000-a000-000000000012', 'qa-s4-pai@example.test',
  '5c000000-0000-4000-a000-000000000012', '2026-11-27.v1', %L,
  '[{"purpose":"vinculo_clinica","granted":true},{"purpose":"vinculo_clinica_plano","granted":true}]'::jsonb, true, null, null)::text$$,
  (SELECT v FROM s4 WHERE k='sha')), 'pai, também responsável legal, tem o próprio vínculo com o mesmo paciente');
SELECT is((SELECT count(*)::int FROM patient_child_links WHERE patient_id = '5d000000-0000-4000-a000-0000000000a1' AND status = 'ativo'), 2,
  'um vínculo ativo por responsável legal');
SELECT throws_ok($$SELECT revoke_patient_link((SELECT v FROM s4 WHERE k='link_pai')::uuid, '5a000000-0000-4000-a000-000000000011', 'QA')$$,
  '42501', 'LINK_REVOKE_FORBIDDEN', 'a mãe não desfaz o vínculo do pai');
SELECT throws_ok($$SELECT revoke_patient_link((SELECT v FROM s4 WHERE k='link_mae')::uuid, '5a000000-0000-4000-a000-000000000002', 'QA')$$,
  '42501', 'LINK_REVOKE_FORBIDDEN', 'coordenação de outra clínica não desfaz o vínculo');
RESET ROLE;

-- ── 3. Leitura e isolamento ─────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"5a000000-0000-4000-a000-000000000011","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM current_clinic_link_consents), 1, 'mãe lê só o próprio consentimento do vínculo');
SELECT is((SELECT count(*)::int FROM current_parental_consents WHERE purpose LIKE 'vinculo%'), 0, 'estado parental não mistura finalidades de vínculo');
SELECT is(clinic_link_purpose_active((SELECT v FROM s4 WHERE k='link_mae')::uuid, 'vinculo_clinica_plano'), false,
  'saldo do plano não consentido pela mãe');
SELECT set_config('request.jwt.claims', '{"sub":"5a000000-0000-4000-a000-000000000002","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM patient_child_links), 0, 'coordenação da clínica B não vê vínculos da clínica A');
SELECT is(clinic_link_purpose_active((SELECT v FROM s4 WHERE k='link_pai')::uuid, 'vinculo_clinica'), false,
  'quem não é parte recebe false (sem vazar existência)');
SELECT set_config('request.jwt.claims', '{"sub":"5a000000-0000-4000-a000-000000000001","role":"authenticated"}', true);
SELECT is(clinic_link_purpose_active((SELECT v FROM s4 WHERE k='link_pai')::uuid, 'vinculo_clinica_plano'), true,
  'coordenação da clínica A vê que o pai consentiu o saldo');
RESET ROLE;

-- ── 4. Mudança e revogação pela família ─────────────────────────────────────
SET LOCAL ROLE service_role;
SELECT lives_ok(format($$SELECT record_clinic_link_consent((SELECT v FROM s4 WHERE k='link_pai')::uuid, '5a000000-0000-4000-a000-000000000012',
  '2026-11-27.v1', %L, 'vinculo_clinica_plano', false, null, null)$$, (SELECT v FROM s4 WHERE k='sha')), 'pai retira só o saldo do plano');
SELECT is(clinic_link_purpose_active((SELECT v FROM s4 WHERE k='link_pai')::uuid, 'vinculo_clinica_plano'), false, 'retirada tem efeito imediato');
SELECT lives_ok($$SELECT revoke_patient_link((SELECT v FROM s4 WHERE k='link_mae')::uuid, '5a000000-0000-4000-a000-000000000011', 'QA')$$,
  'mãe desfaz a própria conexão');
SELECT is((SELECT array_agg(granted ORDER BY seq) FROM consent_records WHERE patient_link_id = (SELECT v FROM s4 WHERE k='link_mae')::uuid),
  ARRAY[true, false], 'livro guarda aceite e revogação, com a clínica identificada');
SELECT is((SELECT count(*)::int FROM patient_child_links WHERE status = 'ativo' AND patient_id = '5d000000-0000-4000-a000-0000000000a1'), 1, 'vínculo do pai continua ativo');
RESET ROLE;

-- ── 5. Exclusão da conta: a prova fica 5 anos, depois sai ───────────────────
SELECT lives_ok($$DELETE FROM auth.users WHERE id = '5a000000-0000-4000-a000-000000000011'$$, 'mãe exclui a conta');
SELECT is((SELECT count(*)::int FROM consent_records WHERE user_id = '5a000000-0000-4000-a000-000000000011'), 2,
  'prova do consentimento continua guardada após a exclusão');
SELECT is((SELECT (retain_until::date - erased_at::date) BETWEEN 1825 AND 1827 AND subject_email_sha256 ~ '^[0-9a-f]{64}$'
             FROM consent_evidence_holds WHERE subject_user_id = '5a000000-0000-4000-a000-000000000011' AND child_id IS NULL), true,
  'guarda registrada por 5 anos, com e-mail só em hash');
SET LOCAL ROLE service_role;
SELECT is(purge_expired_consent_evidence(), 0, 'expurgo antes do prazo não apaga nada');
SELECT throws_ok($$DELETE FROM consent_records$$, '42501', NULL, 'nem service_role apaga a prova direto');
RESET ROLE;
UPDATE consent_evidence_holds SET erased_at = now() - interval '5 years 1 day', retain_until = now() - interval '1 day'
 WHERE subject_user_id = '5a000000-0000-4000-a000-000000000011';
SET LOCAL ROLE service_role;
SELECT is(purge_expired_consent_evidence(), 2, 'depois do prazo o expurgo apaga a prova da conta excluída');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
