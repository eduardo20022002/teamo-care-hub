-- ============================================================================
-- M7 · Segurança e LGPD · Endurecimento de RLS
--   #93  policies clinic_* sem "TO authenticated" (valiam para PUBLIC, incluindo anon)
--   #125 idem fora do módulo de clínicas (parent_professional_*, subscriptions)
--   #70  parent_professional_messages: FOR ALL permitia UPDATE/DELETE de mensagem
--        da outra parte pela API direta (sessão do próprio usuário + chave pública)
--   novo therapeutic_milestones: policy "parent can mark celebration seen" deixava
--        o responsável alterar QUALQUER coluna de um marco terapêutico (status,
--        título, datas), não só parent_celebrated_at.
--
-- Não muda o que o app faz hoje: todas as escritas desses fluxos passam por
-- ServerFn com service_role (src/lib/parent-professional.functions.ts:600-611,
-- src/lib/therapist.functions.ts:1172-1177), que ignora RLS.
--
-- APLICAÇÃO EM PRODUÇÃO = NÍVEL C: só com aprovação explícita do fundador.
-- Teste: supabase/tests/rls_hardening_test.sql (pgTAP).
-- ============================================================================

-- 1. #93 + #125 — escopo de papel explícito (defesa em profundidade).
--    Lista explícita e revisável. Policy ausente no banco (drift entre o
--    repositório e o projeto) gera NOTICE em vez de abortar a migração.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
    ('clinic_rooms', 'clinic_rooms_select'),   -- 20260612000000_clinic_agenda.sql:21 (SELECT)
    ('clinic_rooms', 'clinic_rooms_insert'),   -- 20260612000000_clinic_agenda.sql:24 (INSERT)
    ('clinic_rooms', 'clinic_rooms_update'),   -- 20260612000000_clinic_agenda.sql:27 (UPDATE)
    ('clinic_rooms', 'clinic_rooms_delete'),   -- 20260612000000_clinic_agenda.sql:30 (DELETE)
    ('clinic_therapist_availability', 'clinic_therapist_availability_select'),   -- 20260612000000_clinic_agenda.sql:47 (SELECT)
    ('clinic_therapist_availability', 'clinic_therapist_availability_insert'),   -- 20260612000000_clinic_agenda.sql:50 (INSERT)
    ('clinic_therapist_availability', 'clinic_therapist_availability_update'),   -- 20260612000000_clinic_agenda.sql:53 (UPDATE)
    ('clinic_therapist_availability', 'clinic_therapist_availability_delete'),   -- 20260612000000_clinic_agenda.sql:56 (DELETE)
    ('clinic_recurring_schedules', 'clinic_recurring_schedules_select'),   -- 20260612000000_clinic_agenda.sql:81 (SELECT)
    ('clinic_recurring_schedules', 'clinic_recurring_schedules_insert'),   -- 20260612000000_clinic_agenda.sql:84 (INSERT)
    ('clinic_recurring_schedules', 'clinic_recurring_schedules_update'),   -- 20260612000000_clinic_agenda.sql:87 (UPDATE)
    ('clinic_recurring_schedules', 'clinic_recurring_schedules_delete'),   -- 20260612000000_clinic_agenda.sql:90 (DELETE)
    ('clinic_sessions', 'clinic_sessions_select'),   -- 20260612000000_clinic_agenda.sql:118 (SELECT)
    ('clinic_sessions', 'clinic_sessions_insert'),   -- 20260612000000_clinic_agenda.sql:121 (INSERT)
    ('clinic_sessions', 'clinic_sessions_update'),   -- 20260612000000_clinic_agenda.sql:124 (UPDATE)
    ('clinic_sessions', 'clinic_sessions_delete'),   -- 20260612000000_clinic_agenda.sql:127 (DELETE)
    ('clinic_replacements', 'clinic_replacements_select'),   -- 20260612000000_clinic_agenda.sql:164 (SELECT)
    ('clinic_replacements', 'clinic_replacements_insert'),   -- 20260612000000_clinic_agenda.sql:167 (INSERT)
    ('clinic_replacements', 'clinic_replacements_update'),   -- 20260612000000_clinic_agenda.sql:170 (UPDATE)
    ('clinic_replacements', 'clinic_replacements_delete'),   -- 20260612000000_clinic_agenda.sql:173 (DELETE)
    ('clinic_therapist_absences', 'clinic_therapist_absences_select'),   -- 20260612000000_clinic_agenda.sql:208 (SELECT)
    ('clinic_therapist_absences', 'clinic_therapist_absences_insert'),   -- 20260612000000_clinic_agenda.sql:211 (INSERT)
    ('clinic_therapist_absences', 'clinic_therapist_absences_update'),   -- 20260612000000_clinic_agenda.sql:214 (UPDATE)
    ('clinic_therapist_absences', 'clinic_therapist_absences_delete'),   -- 20260612000000_clinic_agenda.sql:217 (DELETE)
    ('evaluation_reports', 'evaluation_reports_select'),   -- 20260613000000_clinic_evaluation.sql:41 (SELECT)
    ('evaluation_reports', 'evaluation_reports_insert'),   -- 20260613000000_clinic_evaluation.sql:47 (INSERT)
    ('evaluation_reports', 'evaluation_reports_update'),   -- 20260613000000_clinic_evaluation.sql:53 (UPDATE)
    ('evaluation_goals', 'evaluation_goals_select'),   -- 20260613000000_clinic_evaluation.sql:72 (SELECT)
    ('evaluation_goals', 'evaluation_goals_insert'),   -- 20260613000000_clinic_evaluation.sql:81 (INSERT)
    ('evaluation_goals', 'evaluation_goals_update'),   -- 20260613000000_clinic_evaluation.sql:90 (UPDATE)
    ('evaluation_goals', 'evaluation_goals_delete'),   -- 20260613000000_clinic_evaluation.sql:99 (DELETE)
    ('patient_profiles', 'patient_profiles_coordinator_all'),   -- 20260613000000_clinic_evaluation.sql:150 (ALL)
    ('patient_profiles', 'patient_profiles_therapist_select'),   -- 20260613000000_clinic_evaluation.sql:153 (SELECT)
    ('clinic_form_tokens', 'clinic_form_tokens_member_select'),   -- 20260613000001_clinic_form_tokens.sql:22 (SELECT)
    ('clinic_form_tokens', 'clinic_form_tokens_member_insert'),   -- 20260613000001_clinic_form_tokens.sql:25 (INSERT)
    ('insurance_authorizations', 'insurance_authorizations_coordinator_all'),   -- 20260614000000_clinic_financial.sql:33 (ALL)
    ('clinic_payment_records', 'clinic_payment_records_coordinator_all'),   -- 20260614000000_clinic_financial.sql:55 (ALL)
    ('clinic_communications', 'clinic_communications_member_select'),   -- 20260615000000_clinic_communications.sql:52 (SELECT)
    ('clinic_communications', 'clinic_communications_coordinator_insert'),   -- 20260615000000_clinic_communications.sql:57 (INSERT)
    ('clinic_communications', 'clinic_communications_coordinator_update'),   -- 20260615000000_clinic_communications.sql:62 (UPDATE)
    ('clinic_groups', 'clinic_groups_member_select'),   -- 20260616000000_clinic_groups.sql:31 (SELECT)
    ('clinic_groups', 'clinic_groups_coordinator_write'),   -- 20260616000000_clinic_groups.sql:35 (INSERT)
    ('clinic_groups', 'clinic_groups_coordinator_update'),   -- 20260616000000_clinic_groups.sql:39 (UPDATE)
    ('clinic_groups', 'clinic_groups_coordinator_delete'),   -- 20260616000000_clinic_groups.sql:43 (DELETE)
    ('clinic_group_members', 'clinic_group_members_member_select'),   -- 20260616000000_clinic_groups.sql:63 (SELECT)
    ('clinic_group_members', 'clinic_group_members_coordinator_insert'),   -- 20260616000000_clinic_groups.sql:73 (INSERT)
    ('clinic_group_members', 'clinic_group_members_coordinator_update'),   -- 20260616000000_clinic_groups.sql:83 (UPDATE)
    ('parent_professional_invites', 'parent_professional_invites_parent_select'),   -- 20260618000000_parent_professional_access.sql:49 (SELECT)
    ('parent_professional_invites', 'parent_professional_invites_parent_insert'),   -- 20260618000000_parent_professional_access.sql:53 (INSERT)
    ('parent_professional_invites', 'parent_professional_invites_accepted_select'),   -- 20260618000000_parent_professional_access.sql:58 (SELECT)
    ('parent_professional_access', 'parent_professional_access_parent_select'),   -- 20260618000000_parent_professional_access.sql:88 (SELECT)
    ('parent_professional_access', 'parent_professional_access_professional_select'),   -- 20260618000000_parent_professional_access.sql:93 (SELECT)
    ('subscriptions', 'subscriptions_owner_select')    -- 20260620000000_subscriptions.sql:42 (SELECT)
    ) AS t(tbl, pol)
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = r.tbl AND policyname = r.pol
    ) THEN
      EXECUTE format('ALTER POLICY %I ON public.%I TO authenticated', r.pol, r.tbl);
    ELSE
      RAISE NOTICE 'policy % em % não encontrada (drift?)', r.pol, r.tbl;
    END IF;
  END LOOP;
END
$$;

-- 2. #70 — mensagens pai <-> profissional: leitura e envio pelo participante;
--    sem UPDATE/DELETE pelo cliente (histórico imutável; read_at é gravado no
--    servidor com service_role).
DROP POLICY IF EXISTS "parent_professional_messages_parent" ON public.parent_professional_messages;
DROP POLICY IF EXISTS "parent_professional_messages_professional" ON public.parent_professional_messages;

CREATE POLICY "parent_professional_messages_parent_select"
  ON public.parent_professional_messages FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.parent_professional_access a
      WHERE a.id = access_id AND a.parent_id = auth.uid() AND a.status = 'active'
    )
  );

CREATE POLICY "parent_professional_messages_professional_select"
  ON public.parent_professional_messages FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.parent_professional_access a
      WHERE a.id = access_id AND a.professional_id = auth.uid() AND a.status = 'active'
    )
  );

CREATE POLICY "parent_professional_messages_parent_insert"
  ON public.parent_professional_messages FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid() AND author_type = 'parent'
    AND EXISTS (
      SELECT 1 FROM public.parent_professional_access a
      WHERE a.id = access_id AND a.parent_id = auth.uid() AND a.status = 'active'
    )
  );

CREATE POLICY "parent_professional_messages_professional_insert"
  ON public.parent_professional_messages FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid() AND author_type = 'professional'
    AND EXISTS (
      SELECT 1 FROM public.parent_professional_access a
      WHERE a.id = access_id AND a.professional_id = auth.uid() AND a.status = 'active'
    )
  );

-- 3. Marcos terapêuticos: o responsável não escreve direto na tabela. A marcação
--    de "celebrado" já é feita no servidor (markMilestoneCelebratedServer, com
--    service_role e filtro por child_id/therapist_id do acesso ativo).
DROP POLICY IF EXISTS "parent can mark celebration seen" ON public.therapeutic_milestones;
