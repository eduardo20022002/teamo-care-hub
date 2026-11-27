-- ============================================================================
-- R4-D · Seed fictício do convênio da fatia 1 · cenário do Davi (P09, doc 60)
-- Senha de fono "QA-GIR-0003" com 8 sessões (seed Girassol QA da parte A):
-- 8 sessões realizadas dentro da validade -> saldo 0; a 9ª (a próxima
-- agendada) fica "sem cobertura" (V07), sem apagar nada.
-- Depois roda o job de alertas uma vez (marco de vencimento + "Renovar").
-- Pré-requisito: supabase/seed/girassol_qa.sql já aplicado no TEAmo - Dev.
-- Idempotente: se as 8 sessões QA R4D já existem, não cria de novo.
-- Só TEAmo - Dev. Tudo inventado e marcado "QA".
--   psql "$DEV_DB_URL" -v ON_ERROR_STOP=1 -f supabase/seed/r4d_davi_convenio_qa.sql
-- ============================================================================
DO $seed$
DECLARE
  c       uuid := 'a0000000-0000-4000-b000-000000000001';   -- Clínica Girassol QA
  p_davi  uuid := 'b2000000-0000-4000-b000-000000000001';   -- Davi QA
  a_fono  uuid := 'b5000000-0000-4000-b000-000000000003';   -- fono, 8 sessões
  room    uuid := 'b1000000-0000-4000-b000-000000000002';   -- Sala Girassol 2 (Fono)
  v_mon   date := date_trunc('week', public.clinic_today())::date;
  u_fono  uuid;
  u_joice uuid;
  d       date;
  n       int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.insurance_authorizations WHERE id = a_fono AND clinic_id = c) THEN
    RAISE EXCEPTION 'Seed Girassol QA ausente: aplique supabase/seed/girassol_qa.sql antes.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.clinic_sessions
              WHERE insurance_authorization_id = a_fono AND coverage_note = 'QA R4D: realizada (seed)') THEN
    RAISE NOTICE 'Cenário do Davi já existe; nada a fazer.'; RETURN;
  END IF;

  SELECT user_id INTO u_fono  FROM public.clinic_members WHERE clinic_id = c AND role = 'therapist' AND specialty = 'fono' LIMIT 1;
  SELECT id      INTO u_joice FROM auth.users WHERE email = 'girassol-joice@example.com';

  -- 8 sessões de fono realizadas (segundas e quartas das 4 semanas anteriores), 14h.
  FOREACH d IN ARRAY ARRAY[v_mon - 28, v_mon - 26, v_mon - 21, v_mon - 19,
                           v_mon - 14, v_mon - 12, v_mon - 7,  v_mon - 5] LOOP
    INSERT INTO public.clinic_sessions (clinic_id, patient_id, patient_name, therapist_user_id, room_id,
        session_date, start_time, duration_minutes, session_type, location, specialty,
        insurance_authorization_id, coverage_status, coverage_note, status, actual_start, actual_end, created_by)
    VALUES (c, p_davi, 'Davi QA', u_fono, room, d, '14:00', 40, 'terapeutica', 'clinica', 'fono',
        a_fono, 'coberta', 'QA R4D: realizada (seed)', 'realizada',
        (d + time '14:00') AT TIME ZONE 'America/Sao_Paulo',
        (d + time '14:40') AT TIME ZONE 'America/Sao_Paulo', u_joice);
  END LOOP;

  -- As agendadas que passam do autorizado ficam "sem cobertura", com o motivo.
  UPDATE public.clinic_sessions s
     SET coverage_status = 'sem_cobertura',
         coverage_note   = 'Acima do autorizado: a senha de fono liberou 8 sessões (QA)'
    FROM public.v_session_coverage v
   WHERE v.session_id = s.id AND v.authorization_id = a_fono
     AND v.status = 'agendada' AND v.coverage = 'acima_do_autorizado';
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE 'Sessões agendadas marcadas sem cobertura: %', n;

  PERFORM public.generate_insurance_alerts();
END
$seed$;
