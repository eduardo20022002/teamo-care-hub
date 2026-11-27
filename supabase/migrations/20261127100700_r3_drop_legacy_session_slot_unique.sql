-- ============================================================================
-- R3-51 · A restrição única antiga (clínica, terapeuta, data, início) contava
-- também sessões canceladas: depois de cancelar, não dava para reagendar no
-- mesmo horário. O índice parcial clinic_sessions_therapist_slot_uq (100200)
-- já cobre o caso certo (ignora canceladas). Só TEAmo - Dev até aprovação.
-- ============================================================================
ALTER TABLE public.clinic_sessions
  DROP CONSTRAINT IF EXISTS clinic_sessions_clinic_id_therapist_user_id_session_date_st_key;
