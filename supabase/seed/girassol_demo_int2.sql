-- ============================================================================
-- Seed da demo (doc 71 §2.1, missão INT-2), Clínica Girassol QA, só TEAmo - Dev.
-- Tudo fictício, "QA", e-mails @example.com. Roda como dono do banco.
--   1. Fila: 3 casos novos (aguardando, triagem), um de hoje vindo do link público.
--   2. Davi, TO: senha QA-GIR-0005, 8 sessões, 3 realizadas, vence em 12 dias;
--      1 sessão de TO HOJE às 10h, agendada, com o Henrique (terapeuta de TO do seed;
--      o Lucas é AT de ABA e já atende o Arthur às 10h), ligada à senha (saldo 5).
--   3. Davi, fono: a QA-GIR-0003 fica como está (a sessão de 02/12 é a 9ª).
--   4. Sofia: aceite retroativo (D2) das 3 sessões particulares de psicologia.
-- Reexecutável: o que já existe não é duplicado. No dia da demo, rodar de novo
-- move a sessão de TO ainda agendada para hoje às 10h.
--   psql "$DEV_DB_URL" -v ON_ERROR_STOP=1 -f supabase/seed/girassol_demo_int2.sql
-- ============================================================================
DO $demo$
DECLARE
  c        uuid := 'a0000000-0000-4000-b000-000000000001';
  davi     uuid := 'b2000000-0000-4000-b000-000000000001';
  sofia    uuid := 'b2000000-0000-4000-b000-000000000002';
  cov_davi uuid := 'b4000000-0000-4000-b000-000000000001';
  aut_to   uuid := 'b5000000-0000-4000-b000-000000000005';
  sala_to  uuid := 'b1000000-0000-4000-b000-000000000003';
  u_joice uuid; u_henrique uuid; u_claudia uuid;
  w int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.clinics WHERE id = c) THEN
    RAISE EXCEPTION 'Girassol QA ausente: rode supabase/seed/girassol_qa.sql antes.';
  END IF;
  SELECT id INTO u_joice   FROM auth.users WHERE email = 'girassol-joice@example.com';
  SELECT id INTO u_henrique FROM auth.users WHERE email = 'girassol-henrique@example.com';
  SELECT id INTO u_claudia FROM auth.users WHERE email = 'girassol-claudia@example.com';

  -- 1. Fila de espera ---------------------------------------------------------
  INSERT INTO public.queue_entries (clinic_id, child_name, child_birthdate, modalidades,
      responsavel_nome, responsavel_email, status, priority_tier, form_payload, created_at)
  SELECT c, v.nome, v.nasc, v.mods, v.resp, v.email, 'aguardando', 'triagem',
         jsonb_build_object('origem', v.origem, 'qa', true), v.criado
    FROM (VALUES
      ('Criança QA Fila 1', current_date - interval '4 years', ARRAY['aba'],         'Família QA Fila 1', 'qa-fila-1@example.com', 'link_publico', now()),
      ('Criança QA Fila 2', current_date - interval '6 years', ARRAY['fono','to'],   'Família QA Fila 2', 'qa-fila-2@example.com', 'indicacao',    now() - interval '3 days'),
      ('Criança QA Fila 3', current_date - interval '3 years', ARRAY['aba','fono'],  'Família QA Fila 3', 'qa-fila-3@example.com', 'telefone',     now() - interval '6 days')
    ) AS v(nome, nasc, mods, resp, email, origem, criado)
   WHERE NOT EXISTS (SELECT 1 FROM public.queue_entries q WHERE q.clinic_id = c AND q.responsavel_email = v.email);

  -- 2. Davi, TO -----------------------------------------------------------------
  UPDATE public.patient_profiles SET specialties = array_append(specialties, 'to')
   WHERE id = davi AND NOT ('to' = ANY (specialties));

  IF NOT EXISTS (SELECT 1 FROM public.insurance_authorizations WHERE id = aut_to) THEN
    INSERT INTO public.insurance_authorizations (id, clinic_id, patient_profile_id, coverage_id, insurance_plan,
        authorization_number, specialty, table_code, procedure_code, valid_from, valid_until, sessions_authorized,
        status, password, password_valid_until, requested_at, requested_qty, authorized_at, by_court_order, created_by)
    VALUES (aut_to, c, davi, cov_davi, 'Saúde Alfa QA', 'QA-GIR-0005', 'to', '22', 'QA-TO-01',
        current_date - 30, current_date + 12, 8, 'ativa', 'QASENHA05', current_date + 12,
        current_date - 35, 8, current_date - 31, false, u_claudia);

    -- 3 realizadas (segundas anteriores, 10h).
    FOR w IN 1..3 LOOP
      INSERT INTO public.clinic_sessions (clinic_id, patient_id, patient_name, therapist_user_id, room_id, session_date,
          start_time, duration_minutes, session_type, location, specialty, insurance_authorization_id, coverage_status,
          status, actual_start, actual_end, created_by)
      VALUES (c, davi, 'Davi QA', u_henrique, sala_to, current_date - 7 * w, '10:00', 50, 'terapeutica', 'clinica', 'to',
          aut_to, 'coberta', 'realizada',
          ((current_date - 7 * w) + time '10:00') AT TIME ZONE 'America/Sao_Paulo',
          ((current_date - 7 * w) + time '10:50') AT TIME ZONE 'America/Sao_Paulo', u_joice);
    END LOOP;
    -- Hoje, 10h, agendada.
    INSERT INTO public.clinic_sessions (clinic_id, patient_id, patient_name, therapist_user_id, room_id, session_date,
        start_time, duration_minutes, session_type, location, specialty, insurance_authorization_id, coverage_status,
        status, created_by)
    VALUES (c, davi, 'Davi QA', u_henrique, sala_to, current_date, '10:00', 50, 'terapeutica', 'clinica', 'to',
        aut_to, 'coberta', 'agendada', u_joice);
  ELSE
    -- Reexecução (dia da demo): a sessão de TO ainda agendada volta para hoje às 10h.
    UPDATE public.clinic_sessions SET session_date = current_date, start_time = '10:00'
     WHERE insurance_authorization_id = aut_to AND status = 'agendada' AND session_date <> current_date;
  END IF;

  PERFORM public.generate_insurance_alerts();

  -- 4. Sofia: aceite retroativo do particular (D2) -----------------------------
  INSERT INTO public.session_private_agreements (clinic_id, session_id, patient_id, guardian_id, agreed_at,
      agreement_channel, reason, computed_coverage, recorded_by)
  SELECT c, s.id, s.patient_id, g.id, (date '2026-11-09' + time '10:00') AT TIME ZONE 'America/Sao_Paulo',
         'presencial_assinado', 'Plano não cobre psicologia (QA). Aceite retroativo registrado na INT-2.',
         'sem_autorizacao', u_joice
    FROM public.clinic_sessions s
    JOIN public.patient_guardians g
      ON g.patient_id = s.patient_id AND g.is_financial_guardian AND g.clinic_id = c AND g.archived_at IS NULL
   WHERE s.clinic_id = c AND s.patient_id = sofia AND s.coverage_status = 'particular'
     AND NOT EXISTS (SELECT 1 FROM public.session_private_agreements a WHERE a.session_id = s.id);
  UPDATE public.clinic_sessions s
     SET private_agreed_guardian_id = a.guardian_id, private_agreed_at = a.agreed_at
    FROM public.session_private_agreements a
   WHERE a.session_id = s.id AND s.clinic_id = c AND s.patient_id = sofia
     AND s.private_agreed_guardian_id IS NULL;
END
$demo$;
