-- ============================================================================
-- Testes de RLS (pgTAP) · M7 Segurança e LGPD
--   #93/#125 nenhuma policy do schema public vale para PUBLIC (anon incluso)
--   #70      participante não altera nem apaga mensagem da outra parte
--   novo     responsável não altera marco terapêutico pela API direta
--   regressão: anon e usuário sem vínculo não leem nada; participante continua
--              lendo e enviando mensagem própria.
--
-- Rodar: `supabase test db` (stack local) ou `scripts/test-rls.sh` (Postgres 15
-- puro + shim). Usa só dados fictícios "QA"; nunca rodar contra produção.
-- ============================================================================
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = public, extensions;

SELECT plan(10);

-- ── 1. Catálogo ─────────────────────────────────────────────────────────────
SELECT is(
  (SELECT count(*)::int FROM pg_policies
    WHERE schemaname = 'public' AND roles = '{public}'),
  0,
  '#93/#125: nenhuma policy do schema public vale para PUBLIC/anon'
);

SELECT is(
  (SELECT count(*)::int FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'parent_professional_messages'
      AND cmd IN ('UPDATE', 'DELETE', 'ALL')),
  0,
  '#70: parent_professional_messages sem UPDATE/DELETE para o cliente'
);

-- ── 2. Fixtures fictícias (sem gatilhos/FK, só o necessário) ─────────────────
SET LOCAL session_replication_role = replica;

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-a000-000000000001', 'qa-pai@example.test'),
  ('00000000-0000-4000-a000-000000000002', 'qa-profissional@example.test'),
  ('00000000-0000-4000-a000-000000000003', 'qa-outro@example.test'),
  ('00000000-0000-4000-a000-000000000004', 'qa-terapeuta@example.test');

INSERT INTO public.children (id, user_id, name, birth_date) VALUES
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001', 'Criança QA', '2020-01-01');

INSERT INTO public.parent_professional_access (id, parent_id, professional_id, child_id, status) VALUES
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-a000-000000000001',
   '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-b000-000000000001', 'active');

INSERT INTO public.parent_professional_messages (id, access_id, author_id, author_type, content) VALUES
  ('00000000-0000-4000-d000-000000000001', '00000000-0000-4000-c000-000000000001',
   '00000000-0000-4000-a000-000000000002', 'professional', 'Mensagem QA do profissional'),
  ('00000000-0000-4000-d000-000000000002', '00000000-0000-4000-c000-000000000001',
   '00000000-0000-4000-a000-000000000001', 'parent', 'Mensagem QA do responsável');

INSERT INTO public.therapist_parent_access (id, therapist_id, parent_id, child_id, invite_id, relation, alias, status) VALUES
  ('00000000-0000-4000-e000-000000000001', '00000000-0000-4000-a000-000000000004',
   '00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001',
   '00000000-0000-4000-e000-000000000099', 'mae', 'QA', 'active');

INSERT INTO public.therapeutic_milestones (id, therapist_id, child_id, title, area, status) VALUES
  ('00000000-0000-4000-f000-000000000001', '00000000-0000-4000-a000-000000000004',
   '00000000-0000-4000-b000-000000000001', 'Marco QA', 'comunicacao', 'em_progresso');

SET LOCAL session_replication_role = origin;

-- Resultados coletados sob cada papel e verificados depois como postgres.
CREATE TEMP TABLE _r (k text PRIMARY KEY, v text);
GRANT ALL ON _r TO anon, authenticated;

-- ── 3. Responsável (authenticated, sub = pai) ───────────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000001","role":"authenticated"}', true);

INSERT INTO _r SELECT 'pai_le', count(*)::text FROM public.parent_professional_messages;

-- tentativa de adulterar e apagar a mensagem do profissional
UPDATE public.parent_professional_messages
   SET content = 'adulterada', author_id = '00000000-0000-4000-a000-000000000001', author_type = 'parent'
 WHERE id = '00000000-0000-4000-d000-000000000001';
DELETE FROM public.parent_professional_messages
 WHERE id = '00000000-0000-4000-d000-000000000001';

-- tentativa de alterar marco terapêutico do terapeuta
UPDATE public.therapeutic_milestones
   SET status = 'pausado', title = 'Marco adulterado'
 WHERE id = '00000000-0000-4000-f000-000000000001';

-- envio de mensagem própria continua permitido
INSERT INTO public.parent_professional_messages (access_id, author_id, author_type, content)
VALUES ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-a000-000000000001', 'parent', 'Nova QA');

-- ── 4. Usuário sem vínculo ──────────────────────────────────────────────────
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000003","role":"authenticated"}', true);
INSERT INTO _r SELECT 'outro_le', count(*)::text FROM public.parent_professional_messages;

-- ── 5. Anônimo (chave pública, sem sessão) ───────────────────────────────────
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
INSERT INTO _r SELECT 'anon_msgs', count(*)::text FROM public.parent_professional_messages;
INSERT INTO _r SELECT 'anon_children', count(*)::text FROM public.children;
INSERT INTO _r SELECT 'anon_access', count(*)::text FROM public.parent_professional_access;

RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);

-- ── 6. Verificações ─────────────────────────────────────────────────────────
SELECT is((SELECT v FROM _r WHERE k = 'pai_le'), '2',
  'responsável lê as mensagens do próprio acesso');
SELECT is(
  (SELECT content FROM public.parent_professional_messages WHERE id = '00000000-0000-4000-d000-000000000001'),
  'Mensagem QA do profissional',
  '#70: responsável não altera nem apaga mensagem do profissional');
SELECT is(
  (SELECT status || '|' || title FROM public.therapeutic_milestones WHERE id = '00000000-0000-4000-f000-000000000001'),
  'em_progresso|Marco QA',
  'responsável não altera marco terapêutico pela API direta');
SELECT is(
  (SELECT count(*)::int FROM public.parent_professional_messages WHERE content = 'Nova QA'),
  1,
  'responsável continua podendo enviar mensagem própria');
SELECT is((SELECT v FROM _r WHERE k = 'outro_le'), '0',
  'usuário sem vínculo não lê mensagens');
SELECT is((SELECT v FROM _r WHERE k = 'anon_msgs'), '0', 'anon não lê mensagens');
SELECT is((SELECT v FROM _r WHERE k = 'anon_children'), '0', 'anon não lê crianças');
SELECT is((SELECT v FROM _r WHERE k = 'anon_access'), '0', 'anon não lê vínculos');

SELECT * FROM finish();
ROLLBACK;
