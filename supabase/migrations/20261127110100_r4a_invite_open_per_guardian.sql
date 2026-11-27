-- ============================================================================
-- R4 · parte A · Depois do S4 (um vínculo por responsável legal), o convite
-- aberto passa a ser um por (paciente, responsável), não um por paciente:
-- mãe e pai podem ter convites abertos ao mesmo tempo. Só TEAmo - Dev até aprovação.
-- ============================================================================
DROP INDEX IF EXISTS public.patient_link_invites_open_uq;
CREATE UNIQUE INDEX IF NOT EXISTS patient_link_invites_open_guardian_uq
  ON public.patient_link_invites (patient_id, guardian_id)
  WHERE used_at IS NULL AND revoked_at IS NULL;
