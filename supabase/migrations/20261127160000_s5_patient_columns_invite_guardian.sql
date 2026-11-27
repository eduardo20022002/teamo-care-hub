-- ============================================================================
-- security(rls): S5 · revisão de segurança da fatia 1 (27/11/2026)
-- Segurança e LGPD TEAmo. Só TEAmo - Dev até aprovação (produção = nível C).
--
-- 1. patient_profiles: a 20261127100100 trocou o "coordenação ALL" por
--    can_read_patient(id), que inclui recepção e faturamento, e o GRANT
--    vinha da tabela inteira. Resultado: recepção e faturamento liam CID,
--    diagnóstico, CPF da criança e dados de convênio direto pela API, com o
--    próprio login (conferido no Dev). O app lê paciente só por ServerFn
--    (service_role, com projeção por papel). Aqui o cliente perde o SELECT das
--    colunas sensíveis; continua com as colunas de identificação e agenda.
-- 2. patient_link_invites: o convite novo precisa apontar para um responsável
--    (S4: um vínculo por responsável legal). Sem isso, o índice único
--    (patient_id, guardian_id) não segura convite duplicado (NULL é distinto).
-- ============================================================================

-- ── 1. Colunas sensíveis do paciente fora do alcance do cliente ─────────────
REVOKE SELECT ON public.patient_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, clinic_id, child_full_name, child_birthdate, status, care_status,
              payer_type, payment_type, source, specialties, queue_entry_id,
              evaluation_report_id, external_ref, created_by, created_at, updated_at,
              approved_at, approved_by, archived_at)
  ON public.patient_profiles TO authenticated;
GRANT ALL ON public.patient_profiles TO service_role;

COMMENT ON COLUMN public.patient_profiles.cid IS
  'Dado sensível (LGPD art. 11). Sem SELECT para o cliente (S5); leitura só por ServerFn, coordenação e equipe do paciente.';
COMMENT ON COLUMN public.patient_profiles.diagnosis_text IS
  'Dado sensível (LGPD art. 11). Sem SELECT para o cliente (S5); leitura só por ServerFn, coordenação e equipe do paciente.';

-- ── 2. Convite sempre com responsável ───────────────────────────────────────
ALTER TABLE public.patient_link_invites
  DROP CONSTRAINT IF EXISTS patient_link_invites_guardian_required;
ALTER TABLE public.patient_link_invites
  ADD CONSTRAINT patient_link_invites_guardian_required CHECK (guardian_id IS NOT NULL) NOT VALID;
