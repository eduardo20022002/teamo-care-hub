-- ============================================================================
-- Testes (pgTAP) · #5 / LGPD · consentimento parental gravado no servidor
--   migrações 20261127020000_parental_consent_records e
--             20261127020100_children_insert_requires_consent
-- Só dados fictícios "QA". Nunca rodar contra produção.
-- ============================================================================
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(26);

SET LOCAL session_replication_role = replica;
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-a000-0000000005a1', 'qa-consent-pai@example.test'),
  ('00000000-0000-4000-a000-0000000005a2', 'qa-consent-outro@example.test');
INSERT INTO public.profiles (id, email, user_type, is_admin, parent_plan) VALUES
  ('00000000-0000-4000-a000-0000000005a1', 'qa-consent-pai@example.test', 'parent', false, 'premium'),
  ('00000000-0000-4000-a000-0000000005a2', 'qa-consent-outro@example.test', 'parent', false, 'premium');
SET LOCAL session_replication_role = origin;

CREATE TEMP TABLE s2c (k text PRIMARY KEY, v text) ON COMMIT DROP;
GRANT ALL ON s2c TO anon, authenticated, service_role;
INSERT INTO s2c VALUES ('sha', '7de90d6067b6b736d32ea8bc547004d5e640dc6cc6ad8ed71db0e14598d97cb9');

-- ── 1. Catálogo ─────────────────────────────────────────────────────────────
SELECT ok(NOT has_function_privilege('authenticated',
  'public.create_child_with_parental_consent(uuid,text,date,jsonb,text,text,text,text,jsonb,boolean,text,text,text)', 'EXECUTE'),
  'authenticated não chama a função de cadastro com consentimento (só o servidor)');
SELECT ok(NOT has_function_privilege('anon',
  'public.record_parental_consent(uuid,uuid,text,text,text,jsonb,boolean,text,text,text)', 'EXECUTE'),
  'anon não chama record_parental_consent');
SELECT ok(NOT has_function_privilege('authenticated',
  'public._insert_parental_consent(uuid,uuid,text,text,text,jsonb,boolean,text,text,text)', 'EXECUTE'),
  'authenticated não chama a função interna de gravação');
SELECT ok(NOT has_table_privilege('authenticated', 'public.consent_records', 'INSERT,UPDATE,DELETE'),
  'authenticated não escreve em consent_records');
SELECT is((SELECT count(*)::int FROM pg_policies WHERE tablename = 'children' AND cmd = 'INSERT'), 0,
  'children sem policy de INSERT para o cliente');

SELECT ok(NOT has_function_privilege('service_role',
  'public._insert_parental_consent(uuid,uuid,text,text,text,jsonb,boolean,text,text,text)', 'EXECUTE'),
  'nem service_role chama a função interna (pularia a checagem de posse da criança)');
SELECT ok(NOT has_table_privilege('service_role', 'public.consent_records', 'INSERT,UPDATE,DELETE'),
  'service_role não escreve direto em consent_records (só pelas funções)');

-- ── 2. Cliente tentando forjar ──────────────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000005a1","role":"authenticated"}', true);
SELECT throws_ok($$INSERT INTO public.consent_records (user_id, term_kind, term_version, term_sha256, purpose, granted, legal_basis, guardian_declaration, source)
  VALUES ('00000000-0000-4000-a000-0000000005a1', 'consentimento_parental', '2026-11-27.v1', 'x', 'dados_saude_crianca', true, 'lgpd_art7_I', true, 'perfil')$$,
  '42501', NULL, 'cliente não grava consentimento direto pela API');
SELECT throws_ok($$INSERT INTO public.children (user_id, name, birth_date) VALUES ('00000000-0000-4000-a000-0000000005a1', 'Criança QA', '2020-01-01')$$,
  '42501', NULL, 'cliente não cadastra criança sem passar pelo consentimento');
SELECT throws_ok($$SELECT public.create_child_with_parental_consent('00000000-0000-4000-a000-0000000005a1', 'QA', '2020-01-01', '[]', null,
  'consentimento_parental', '2026-11-27.v1', 'x', '[{"purpose":"dados_saude_crianca","granted":true,"legal_basis":"lgpd_art11_I_art14_par1"}]', true, null, null, 'cadastro_crianca')$$,
  '42501', NULL, 'cliente não chama a RPC de cadastro com consentimento');
RESET ROLE;

-- ── 3. Servidor (service_role) ──────────────────────────────────────────────
SET LOCAL ROLE service_role;
SELECT throws_ok($$INSERT INTO public.children (user_id, name, birth_date, created_by_type)
  VALUES ('00000000-0000-4000-a000-0000000005a1', 'Criança QA', '2020-01-01', 'parent')$$,
  '42501', NULL, 'nem service_role insere criança de responsável sem consentimento');
SELECT lives_ok($$INSERT INTO public.children (user_id, name, birth_date, created_by_type)
  VALUES ('00000000-0000-4000-a000-0000000005a2', 'Paciente QA terapeuta', '2020-01-01', 'therapist')$$,
  'cadastro por terapeuta segue o fluxo atual');
SELECT throws_ok(format($$SELECT public.create_child_with_parental_consent('00000000-0000-4000-a000-0000000005a1', 'QA', '2020-01-01', '[]', null,
  'consentimento_parental', '2026-11-27.v1', %L, '[{"purpose":"dados_saude_crianca","granted":true,"legal_basis":"lgpd_art11_I_art14_par1"}]', false, null, null, 'cadastro_crianca')$$,
  (SELECT v FROM s2c WHERE k = 'sha')), '22023', NULL, 'sem declaração de responsável não grava');
SELECT throws_ok($$SELECT public.create_child_with_parental_consent('00000000-0000-4000-a000-0000000005a1', 'QA', '2020-01-01', '[]', null,
  'consentimento_parental', '2026-11-27.v1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  '[{"purpose":"dados_saude_crianca","granted":true,"legal_basis":"lgpd_art11_I_art14_par1"}]', true, null, null, 'cadastro_crianca')$$,
  '22023', NULL, 'hash de texto diferente do termo publicado não grava');
SELECT throws_ok(format($$SELECT public.create_child_with_parental_consent('00000000-0000-4000-a000-0000000005a1', 'QA', '2020-01-01', '[]', null,
  'consentimento_parental', '2026-11-27.v1', %L, '[{"purpose":"comunicacoes","granted":true,"legal_basis":"lgpd_art7_I"}]', true, null, null, 'cadastro_crianca')$$,
  (SELECT v FROM s2c WHERE k = 'sha')), '22023', NULL, 'sem a finalidade obrigatória não cadastra a criança');
SELECT lives_ok(format($$INSERT INTO s2c SELECT 'child', (public.create_child_with_parental_consent('00000000-0000-4000-a000-0000000005a1', 'Criança QA consentida', '2020-01-01', '["tdah"]', 'mae',
  'consentimento_parental', '2026-11-27.v1', %L,
  '[{"purpose":"dados_saude_crianca","granted":true,"legal_basis":"lgpd_art11_I_art14_par1"},{"purpose":"compartilhar_profissionais","granted":false,"legal_basis":"lgpd_art11_I_art14_par1"}]',
  true, 'email_confirmado_sessao:aal1', 'QA', 'cadastro_crianca')).id::text$$,
  (SELECT v FROM s2c WHERE k = 'sha')), 'cadastro com consentimento válido grava criança e consentimento');
SELECT is((SELECT count(*)::int FROM public.consent_records WHERE child_id = (SELECT v FROM s2c WHERE k = 'child')::uuid), 2,
  'uma linha por finalidade, com data do servidor');
SELECT throws_ok(format($$SELECT public.record_parental_consent('00000000-0000-4000-a000-0000000005a2', %L, 'consentimento_parental', '2026-11-27.v1', %L,
  '[{"purpose":"compartilhar_profissionais","granted":true,"legal_basis":"lgpd_art11_I_art14_par1"}]', true, null, null, 'perfil')$$,
  (SELECT v FROM s2c WHERE k = 'child'), (SELECT v FROM s2c WHERE k = 'sha')),
  '42501', NULL, 'outra conta não registra consentimento para criança que não é dela');
SELECT lives_ok(format($$SELECT public.record_parental_consent('00000000-0000-4000-a000-0000000005a1', %L, 'consentimento_parental', '2026-11-27.v1', %L,
  '[{"purpose":"compartilhar_profissionais","granted":true,"legal_basis":"lgpd_art11_I_art14_par1"}]', true, null, null, 'perfil')$$,
  (SELECT v FROM s2c WHERE k = 'child'), (SELECT v FROM s2c WHERE k = 'sha')),
  'responsável muda a escolha depois (novo evento, sem apagar o anterior)');
SELECT throws_ok($$UPDATE public.consent_records SET granted = false$$, '42501', NULL,
  'append-only: nem service_role altera registro');
SELECT throws_ok($$DELETE FROM public.consent_records$$, '42501', NULL,
  'append-only: nem service_role apaga registro diretamente');
RESET ROLE;

-- ── 4. Leitura pelo próprio responsável ─────────────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000005a1","role":"authenticated"}', true);
SELECT is((SELECT granted FROM public.current_parental_consents WHERE purpose = 'compartilhar_profissionais'), true,
  'estado atual reflete o último evento');
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000005a2","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM public.consent_records), 0, 'outra conta não lê os consentimentos alheios');
RESET ROLE;

-- ── 5. Exclusão de conta: dados da família saem; a prova do consentimento fica (S4) ─
SELECT lives_ok($$DELETE FROM auth.users WHERE id = '00000000-0000-4000-a000-0000000005a1'$$,
  'exclusão da conta funciona (direito de eliminação)');
SELECT is((SELECT count(*)::int FROM public.children WHERE user_id = '00000000-0000-4000-a000-0000000005a1'), 0,
  'crianças da conta excluída saem em cascata');
SELECT is((SELECT count(*)::int FROM public.consent_records WHERE user_id = '00000000-0000-4000-a000-0000000005a1'), 3,
  'prova do consentimento fica guardada pelo prazo (art. 16, I), sem IP');

SELECT * FROM finish();
ROLLBACK;
