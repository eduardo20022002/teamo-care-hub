-- ============================================================================
-- Atualiza os vínculos do seed Girassol QA criados ANTES do S4 (Davi e Pedro):
-- desfaz o vínculo antigo (sem registro de consentimento identificado) e
-- refaz o aceite pela RPC do S4. Idempotente. Só TEAmo - Dev (abort sem contas QA).
-- ============================================================================
DO $up$
DECLARE
  c uuid := 'a0000000-0000-4000-b000-000000000001';
  v_sha text;
  r record;
BEGIN
  SELECT text_sha256 INTO v_sha FROM public.consent_terms WHERE kind = 'vinculo_clinica' AND version = '2026-11-27.v1';
  IF v_sha IS NULL THEN RAISE EXCEPTION 'Aplique a migração S4 antes.'; END IF;
  FOR r IN
    SELECT l.id AS link_id, l.patient_id, l.child_id, l.accepted_by_user_id AS uid, g.id AS guardian_id, lower(g.email) AS email
      FROM public.patient_child_links l
      JOIN public.patient_guardians g ON g.patient_id = l.patient_id AND g.user_id = l.accepted_by_user_id
     WHERE l.clinic_id = c AND l.status = 'ativo'
       AND NOT EXISTS (SELECT 1 FROM public.consent_records cr WHERE cr.patient_link_id = l.id)
  LOOP
    UPDATE public.patient_child_links
       SET status = 'revogado', revoked_at = now(), revoked_by_side = 'clinica', revoke_reason_code = 'outro',
           revoke_reason = 'Atualização do seed QA para o consentimento S4', family_notified_at = now()
     WHERE id = r.link_id;
    UPDATE public.patient_link_invites SET revoked_at = now()
     WHERE patient_id = r.patient_id AND guardian_id = r.guardian_id AND used_at IS NULL AND revoked_at IS NULL;
    INSERT INTO public.patient_link_invites (clinic_id, patient_id, guardian_id, email_normalized, token_sha256, expires_at, created_by)
    VALUES (c, r.patient_id, r.guardian_id, r.email,
            encode(extensions.digest('qa-girassol-s4-' || r.email || '-' || r.link_id, 'sha256'), 'hex'),
            now() + interval '7 days', (SELECT owner_id FROM public.clinics WHERE id = c));
    PERFORM public.accept_patient_link_invite(
      encode(extensions.digest('qa-girassol-s4-' || r.email || '-' || r.link_id, 'sha256'), 'hex'),
      r.uid, r.email, r.child_id, '2026-11-27.v1', v_sha,
      CASE WHEN r.email = 'girassol-ana@example.com'
           THEN '[{"purpose":"vinculo_clinica","granted":true},{"purpose":"vinculo_clinica_plano","granted":true}]'::jsonb
           ELSE '[{"purpose":"vinculo_clinica","granted":true}]'::jsonb END,
      true, 'seed-qa', 'seed-qa');
    RAISE NOTICE 'vínculo refeito pelo S4';
  END LOOP;
END $up$;
