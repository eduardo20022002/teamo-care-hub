-- ============================================================================
-- R4-D2 · pgTAP · Ajustes do convênio (REVISAO-CONVENIOS.md P1-1 a P1-4, §3.1, §3.2)
--  1. particular sai da senha, não ocupa vaga e é recusado quando o plano cobre;
--  2. cobertura conta realizadas + agendadas (8 liberadas, 3 feitas, 5 marcadas: a 9ª não é coberta);
--  3. renovar não encerra a anterior; sessões que cabiam nela seguem cobertas;
--  4. aceite do particular em tabela append-only, só responsável financeiro, antes da sessão;
--  5. a coluna da senha não é legível pelo cliente.
-- Roda numa função que desfaz tudo no fim (RAISE): nada fica gravado.
--   psql "$DEV_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/r4d2_convenio_ajustes_test.sql
-- Só dados fictícios "QA". Nunca rodar contra produção.
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.r4d2_tap()
RETURNS SETOF text LANGUAGE plpgsql AS $fn$
DECLARE
  o   text[] := '{}';
  u_coord uuid := 'd2000000-0000-4000-a000-000000000001';
  u_recep uuid := 'd2000000-0000-4000-a000-000000000002';
  u_fono  uuid := 'd2000000-0000-4000-a000-000000000003';
  u_fat   uuid := 'd2000000-0000-4000-a000-000000000004';
  u_cb    uuid := 'd2000000-0000-4000-a000-000000000011';
  c_a uuid := 'd2000000-0000-4000-b000-00000000000a';
  c_b uuid := 'd2000000-0000-4000-b000-00000000000b';
  room_a uuid := 'd2000000-0000-4000-c000-00000000000a';
  room_b uuid := 'd2000000-0000-4000-c000-00000000000b';
  p_davi uuid := 'd2000000-0000-4000-d000-0000000000a1';
  p_b1   uuid := 'd2000000-0000-4000-d000-0000000000b1';
  g_fin  uuid := 'd2000000-0000-4000-f000-000000000001';
  g_leg  uuid := 'd2000000-0000-4000-f000-000000000002';
  g_b    uuid := 'd2000000-0000-4000-f000-000000000003';
  a_fono uuid := 'd2000000-0000-4000-e000-000000000001';
  a_to   uuid := 'd2000000-0000-4000-e000-000000000002';
  a_old  uuid := 'd2000000-0000-4000-e000-000000000003';
  a_new  uuid := 'd2000000-0000-4000-e000-000000000004';
  t date := public.clinic_today();
  s_sched uuid[] := '{}';
  s_id uuid; s_ninth uuid; s_part uuid; s_past uuid; s_b uuid; s_old uuid; s_new uuid;
  n int; v_txt text;
  i int;
BEGIN
  BEGIN
    EXECUTE 'CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions';
    PERFORM set_config('search_path', 'public, extensions, pg_temp', true);
    o := o || plan(37);

    -- ── Fixtures ──────────────────────────────────────────────────────────
    BEGIN
      PERFORM set_config('session_replication_role', 'replica', true);
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    INSERT INTO auth.users (id, email) VALUES
      (u_coord, 'qa-r4d2-coord@example.test'), (u_recep, 'qa-r4d2-recep@example.test'),
      (u_fono,  'qa-r4d2-fono@example.test'),  (u_fat,   'qa-r4d2-fat@example.test'),
      (u_cb,    'qa-r4d2-coord-b@example.test');
    IF current_setting('session_replication_role') = 'replica' THEN
      PERFORM set_config('session_replication_role', 'origin', true);
    END IF;
    INSERT INTO public.clinics (id, name, owner_id) VALUES
      (c_a, 'Clínica QA R4D2 A', u_coord), (c_b, 'Clínica QA R4D2 B', u_cb);
    INSERT INTO public.clinic_members (clinic_id, user_id, role, specialty, joined_at) VALUES
      (c_a, u_coord, 'coordinator',  NULL,   now()),
      (c_a, u_recep, 'receptionist', NULL,   now()),
      (c_a, u_fono,  'therapist',    'fono', now()),
      (c_a, u_fat,   'billing',      NULL,   now()),
      (c_b, u_cb,    'coordinator',  NULL,   now());
    INSERT INTO public.clinic_rooms (id, clinic_id, name) VALUES (room_a, c_a, 'Sala QA R4D2 A'), (room_b, c_b, 'Sala QA R4D2 B');
    INSERT INTO public.patient_profiles (id, clinic_id, child_full_name, child_birthdate, payer_type, cid, source) VALUES
      (p_davi, c_a, 'Davi QA R4D2', '2021-09-01', 'convenio', 'F84.0', 'manual'),
      (p_b1,   c_b, 'Paciente QA R4D2 B1', '2019-01-01', 'convenio', 'F84.0', 'manual');
    INSERT INTO public.patient_guardians (id, clinic_id, patient_id, full_name, relationship, is_legal_guardian, is_financial_guardian) VALUES
      (g_fin, c_a, p_davi, 'Responsável Financeiro QA', 'mae', true,  true),
      (g_leg, c_a, p_davi, 'Responsável Legal QA',      'pai', true,  false),
      (g_b,   c_b, p_b1,   'Responsável QA B',          'mae', true,  true);
    INSERT INTO public.patient_care_team (clinic_id, patient_id, member_user_id, care_role, specialty) VALUES
      (c_a, p_davi, u_fono, 'terapeuta', 'fono');
    INSERT INTO public.insurance_authorizations (id, clinic_id, patient_profile_id, insurance_plan, authorization_number,
        specialty, valid_from, valid_until, sessions_authorized, status, password, created_by) VALUES
      (a_fono, c_a, p_davi, 'Saúde Alfa QA', 'QA-R4D2-FONO', 'fono', t - 30, t + 60, 8, 'ativa', 'QA00SENHA1', u_coord),
      (a_to,   c_a, p_davi, 'Saúde Alfa QA', 'QA-R4D2-TO',   'to',   t - 30, t + 60, 8, 'ativa', NULL, u_coord),
      (a_old,  c_a, p_davi, 'Saúde Alfa QA', 'QA-R4D2-ABA1', 'aba',  t - 30, t + 10, 4, 'ativa', NULL, u_coord);

    -- ── Item 2: 8 liberadas, 3 feitas, 5 marcadas ─────────────────────────
    FOR i IN 1..3 LOOP
      INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
          session_date, start_time, status, insurance_authorization_id)
      VALUES (c_a, u_fono, room_a, 'Davi QA R4D2', p_davi, 'fono', t - 10 + i, '09:00', 'realizada', a_fono);
    END LOOP;
    FOR i IN 1..5 LOOP
      INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
          session_date, start_time, status, insurance_authorization_id)
      VALUES (c_a, u_fono, room_a, 'Davi QA R4D2', p_davi, 'fono', t + i, '09:00', 'agendada', a_fono)
      RETURNING id INTO s_id;
      s_sched := s_sched || s_id;
    END LOOP;
    -- 9ª, ainda sem senha (o que o agendamento pergunta)
    INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
        session_date, start_time, status)
    VALUES (c_a, u_fono, room_a, 'Davi QA R4D2', p_davi, 'fono', t + 20, '09:00', 'agendada')
    RETURNING id INTO s_ninth;

    o := o || is((SELECT remaining_after_scheduled FROM v_authorization_balance WHERE authorization_id = a_fono), 0,
                 'item 2: 8 liberadas - 3 realizadas - 5 agendadas = 0 vagas');
    o := o || is((SELECT sessions_remaining FROM v_authorization_balance WHERE authorization_id = a_fono), 5,
                 'item 2: saldo das realizadas continua 5 (agendada não baixa)');
    o := o || is(public.session_plan_coverage(s_ninth), 'acima_do_autorizado',
                 'item 2: a 9ª (sem senha) não é coberta: conta realizadas e agendadas');
    o := o || is(public.session_plan_coverage(s_sched[5]), 'coberta',
                 'item 2: a 8ª agendada, já na senha, não conta contra si mesma');
    UPDATE public.clinic_sessions SET insurance_authorization_id = a_fono WHERE id = s_ninth;
    o := o || is((SELECT coverage FROM v_session_coverage WHERE session_id = s_ninth), 'acima_do_autorizado',
                 'item 2: ligada à senha, a 9ª agendada fica acima do autorizado na view');
    UPDATE public.clinic_sessions SET insurance_authorization_id = NULL WHERE id = s_ninth;

    -- ── Item 1 e 4: particular ────────────────────────────────────────────
    BEGIN
      PERFORM public.record_private_session_agreement(c_a, ARRAY[s_sched[1]], g_fin, now(), 'presencial_assinado',
                                                      'Família prefere particular', u_recep);
      o := o || ok(false, 'item 1: particular recusado quando o plano cobre a sessão');
    EXCEPTION WHEN OTHERS THEN
      o := o || is(SQLERRM, 'd2_plano_cobre', 'item 1: particular recusado quando o plano cobre a sessão');
    END;
    BEGIN
      PERFORM public.record_private_session_agreement(c_a, ARRAY[s_ninth], g_leg, now(), 'presencial_assinado',
                                                      'Acima do autorizado', u_recep);
      o := o || ok(false, 'item 4: responsável legal que não é o financeiro não aceita particular');
    EXCEPTION WHEN OTHERS THEN
      o := o || is(SQLERRM, 'd2_responsavel', 'item 4: responsável legal que não é o financeiro não aceita particular');
    END;
    BEGIN
      PERFORM public.record_private_session_agreement(c_a, ARRAY[s_ninth], g_fin, now() + interval '1 hour',
                                                      'telefone', 'Acima do autorizado', u_recep);
      o := o || ok(false, 'item 4: aceite com data futura é recusado');
    EXCEPTION WHEN OTHERS THEN
      o := o || is(SQLERRM, 'd2_aceite_futuro', 'item 4: aceite com data futura é recusado');
    END;
    BEGIN
      PERFORM public.record_private_session_agreement(c_a, ARRAY[s_ninth], g_fin, now(), 'telefone',
                                                      'Acima do autorizado', u_fono);
      o := o || ok(false, 'item 4: terapeuta não registra aceite');
    EXCEPTION WHEN OTHERS THEN
      o := o || is(SQLERRM, 'd2_papel', 'item 4: terapeuta não registra aceite');
    END;
    BEGIN
      PERFORM public.record_private_session_agreement(c_a, ARRAY[s_ninth], g_fin, now(), 'telefone', 'x', u_recep);
      o := o || ok(false, 'item 4: motivo é obrigatório');
    EXCEPTION WHEN OTHERS THEN
      o := o || is(SQLERRM, 'd2_motivo', 'item 4: motivo é obrigatório');
    END;
    BEGIN
      PERFORM public.record_private_session_agreement(c_a, ARRAY[s_ninth], g_fin, now(), 'pombo',
                                                      'Acima do autorizado', u_recep);
      o := o || ok(false, 'item 4: canal fora da lista é recusado');
    EXCEPTION WHEN check_violation THEN
      o := o || ok(true, 'item 4: canal fora da lista é recusado');
    END;

    n := public.record_private_session_agreement(c_a, ARRAY[s_ninth], g_fin, now() - interval '1 minute',
                                                 'mensagem_escrita', 'Acima do autorizado do plano', u_recep);
    o := o || is(n, 1, 'item 4: recepção registra o aceite do responsável financeiro');
    o := o || ok((SELECT coverage_status = 'particular' AND insurance_authorization_id IS NULL
                         AND private_agreed_guardian_id = g_fin AND coverage_decided_by = u_recep
                    FROM clinic_sessions WHERE id = s_ninth),
                 'item 1: a sessão particular sai da senha e guarda quem aceitou e quem registrou');
    o := o || ok((SELECT guardian_id = g_fin AND recorded_by = u_recep AND agreement_channel = 'mensagem_escrita'
                         AND computed_coverage = 'acima_do_autorizado' AND reason = 'Acima do autorizado do plano'
                         AND agreed_at <= recorded_at
                    FROM session_private_agreements WHERE session_id = s_ninth),
                 'item 4: aceite guarda quem aceitou, quando, canal, quem registrou, motivo e a cobertura calculada');
    o := o || is((SELECT coverage FROM v_session_coverage WHERE session_id = s_ninth), 'particular',
                 'item 1: a view mostra a sessão como particular');
    o := o || is((SELECT remaining_after_scheduled FROM v_authorization_balance WHERE authorization_id = a_fono), 0,
                 'item 1: a particular não ocupa vaga da senha');

    -- P1-1: 8 de TO realizadas + 1 particular no meio, por data: as 8 seguem faturáveis
    INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
        session_date, start_time, status)
    VALUES (c_a, u_fono, room_a, 'Davi QA R4D2', p_davi, 'to', t - 15, '14:00', 'agendada')
    RETURNING id INTO s_part;
    FOR i IN 1..8 LOOP
      INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
          session_date, start_time, status, insurance_authorization_id)
      VALUES (c_a, u_fono, room_a, 'Davi QA R4D2', p_davi, 'to', t - 20 + i, '15:00', 'realizada', a_to);
    END LOOP;
    -- o plano já não tem vaga na data: aceite (anterior à sessão) é aceito
    PERFORM public.record_private_session_agreement(c_a, ARRAY[s_part], g_fin, now() - interval '20 days',
                                                    'presencial_assinado', 'Família pediu sessão extra', u_coord);
    UPDATE public.clinic_sessions SET status = 'realizada' WHERE id = s_part;
    o := o || is((SELECT count(*)::int FROM v_session_coverage WHERE authorization_id = a_to AND billable), 8,
                 'P1-1: 8 de convênio + 1 particular no meio: as 8 continuam faturáveis');
    o := o || ok((SELECT sessions_over = 0 AND sessions_remaining = 0 FROM v_authorization_balance WHERE authorization_id = a_to),
                 'P1-1: a particular não empurra nenhuma para acima do autorizado');

    -- O aceite vem antes da sessão
    INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
        session_date, start_time, status)
    VALUES (c_a, u_fono, room_a, 'Davi QA R4D2', p_davi, 'to', t - 2, '08:00', 'agendada')
    RETURNING id INTO s_past;
    BEGIN
      PERFORM public.record_private_session_agreement(c_a, ARRAY[s_past], g_fin, now() - interval '1 minute',
                                                      'telefone', 'Registro depois da sessão', u_recep);
      o := o || ok(false, 'item 4: aceite depois do início da sessão é recusado');
    EXCEPTION WHEN OTHERS THEN
      o := o || is(SQLERRM, 'd2_aceite_depois_da_sessao', 'item 4: aceite depois do início da sessão é recusado');
    END;
    UPDATE public.clinic_sessions SET status = 'realizada' WHERE id = s_past;
    BEGIN
      PERFORM public.record_private_session_agreement(c_a, ARRAY[s_past], g_fin, now() - interval '5 days',
                                                      'telefone', 'Sessão já realizada', u_recep);
      o := o || ok(false, 'item 4: sessão já realizada não vira particular');
    EXCEPTION WHEN OTHERS THEN
      o := o || is(SQLERRM, 'd2_sessao_nao_agendada', 'item 4: sessão já realizada não vira particular');
    END;

    -- Só pela função: gravar direto é recusado
    BEGIN
      UPDATE public.clinic_sessions SET coverage_status = 'particular', private_agreed_at = now() WHERE id = s_sched[2];
      o := o || ok(false, 'item 4: virar particular sem aceite registrado é recusado');
    EXCEPTION WHEN check_violation THEN
      o := o || is(SQLERRM, 'd2_particular_sem_aceite', 'item 4: virar particular sem aceite registrado é recusado');
    END;
    BEGIN
      UPDATE public.clinic_sessions SET insurance_authorization_id = a_fono WHERE id = s_ninth;
      o := o || ok(false, 'item 1: sessão particular não volta para a senha');
    EXCEPTION WHEN check_violation THEN
      o := o || is(SQLERRM, 'd2_particular_com_senha', 'item 1: sessão particular não volta para a senha');
    END;

    -- Outra clínica
    INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
        session_date, start_time, status)
    VALUES (c_b, u_cb, room_b, 'Paciente QA R4D2 B1', p_b1, 'fono', t + 3, '09:00', 'agendada')
    RETURNING id INTO s_b;
    BEGIN
      PERFORM public.record_private_session_agreement(c_a, ARRAY[s_b], g_fin, now(), 'telefone',
                                                      'Sessão de outra clínica', u_recep);
      o := o || ok(false, 'isolamento: não registra particular em sessão de outra clínica');
    EXCEPTION WHEN OTHERS THEN
      o := o || is(SQLERRM, 'd2_sessao', 'isolamento: não registra particular em sessão de outra clínica');
    END;

    -- Append-only
    BEGIN
      UPDATE public.session_private_agreements SET reason = 'alterado' WHERE session_id = s_ninth;
      o := o || ok(false, 'item 4: o aceite não pode ser alterado');
    EXCEPTION WHEN insufficient_privilege THEN
      o := o || ok(true, 'item 4: o aceite não pode ser alterado');
    END;
    BEGIN
      DELETE FROM public.session_private_agreements WHERE session_id = s_ninth;
      o := o || ok(false, 'item 4: o aceite não pode ser apagado');
    EXCEPTION WHEN insufficient_privilege THEN
      o := o || ok(true, 'item 4: o aceite não pode ser apagado');
    END;

    -- ── Item 3: renovação não encerra a anterior ──────────────────────────
    INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
        session_date, start_time, status, insurance_authorization_id)
    VALUES (c_a, u_fono, room_a, 'Davi QA R4D2', p_davi, 'aba', t + 5, '10:00', 'agendada', a_old)
    RETURNING id INTO s_old;
    INSERT INTO public.insurance_authorizations (id, clinic_id, patient_profile_id, insurance_plan, authorization_number,
        specialty, valid_from, valid_until, sessions_authorized, status, renewal_of, created_by)
    VALUES (a_new, c_a, p_davi, 'Saúde Alfa QA', 'QA-R4D2-ABA2', 'aba', t + 11, t + 100, 40, 'ativa', a_old, u_coord);
    INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
        session_date, start_time, status)
    VALUES (c_a, u_fono, room_a, 'Davi QA R4D2', p_davi, 'aba', t + 20, '10:00', 'agendada')
    RETURNING id INTO s_new;
    o := o || ok((SELECT status = 'ativa' AND situation NOT IN ('encerrada','vencida','esgotada')
                    FROM v_authorization_balance WHERE authorization_id = a_old),
                 'item 3: renovar não encerra a anterior, ainda válida e com saldo');
    o := o || is((SELECT coverage FROM v_session_coverage WHERE session_id = s_old), 'coberta',
                 'item 3: sessão que cabia na anterior continua coberta por ela');
    o := o || is(public.session_plan_coverage(s_new), 'coberta',
                 'item 3: sessão no período novo é coberta pela renovação');
    o := o || is((SELECT renewed_by FROM v_authorization_balance WHERE authorization_id = a_old), a_new,
                 'item 3: a anterior aponta para a renovação');

    -- ── RLS e privilégios ─────────────────────────────────────────────────
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u_recep, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO n FROM session_private_agreements;
    EXECUTE 'RESET ROLE';
    o := o || is(n, 2, 'RLS: recepção da clínica lê os aceites da clínica');

    PERFORM set_config('request.jwt.claims', json_build_object('sub', u_fono, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO n FROM session_private_agreements;
    EXECUTE 'RESET ROLE';
    o := o || is(n, 0, 'RLS: terapeuta não lê aceites do particular');

    PERFORM set_config('request.jwt.claims', json_build_object('sub', u_cb, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO n FROM session_private_agreements;
    EXECUTE 'RESET ROLE';
    o := o || is(n, 0, 'RLS: coordenação de outra clínica não lê aceites');

    BEGIN
      PERFORM set_config('request.jwt.claims', json_build_object('sub', u_coord, 'role', 'authenticated')::text, true);
      EXECUTE 'SET LOCAL ROLE authenticated';
      INSERT INTO session_private_agreements (clinic_id, session_id, patient_id, guardian_id, agreed_at,
          agreement_channel, reason, computed_coverage, recorded_by)
      VALUES (c_a, s_sched[3], p_davi, g_fin, now(), 'telefone', 'Direto pelo cliente', 'sem_autorizacao', u_coord);
      EXECUTE 'RESET ROLE';
      o := o || ok(false, 'RLS: o cliente não grava aceite direto');
    EXCEPTION WHEN insufficient_privilege THEN
      EXECUTE 'RESET ROLE';
      o := o || ok(true, 'RLS: o cliente não grava aceite direto');
    END;
    PERFORM set_config('request.jwt.claims', '', true);

    o := o || ok(NOT has_function_privilege('authenticated', 'public.record_private_session_agreement(uuid, uuid[], uuid, timestamptz, text, text, uuid, text)', 'EXECUTE')
             AND NOT has_function_privilege('anon', 'public.record_private_session_agreement(uuid, uuid[], uuid, timestamptz, text, text, uuid, text)', 'EXECUTE')
             AND NOT has_function_privilege('authenticated', 'public.session_plan_coverage(uuid)', 'EXECUTE')
             AND NOT has_function_privilege('anon', 'public.session_plan_coverage(uuid)', 'EXECUTE'),
                 'SECURITY DEFINER novas: só service_role executa');
    o := o || ok(NOT has_table_privilege('anon', 'public.session_private_agreements', 'SELECT'),
                 'anon: sem leitura dos aceites');
    o := o || is((SELECT count(*)::int FROM pg_policies
                    WHERE tablename = 'session_private_agreements' AND roles <> '{authenticated}'), 0,
                 'RLS: policies da tabela nova são TO authenticated');
    o := o || ok(NOT has_column_privilege('authenticated', 'public.insurance_authorizations', 'password', 'SELECT')
             AND NOT has_column_privilege('anon', 'public.insurance_authorizations', 'password', 'SELECT'),
                 'item 5: o cliente não lê a senha da autorização (só ServerFn auditada)');

    o := o || ARRAY(SELECT * FROM finish());
    RAISE EXCEPTION 'r4d2_rollback';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM <> 'r4d2_rollback' THEN
        o := o || ('not ok - erro inesperado: ' || SQLERRM);
      END IF;
    WHEN OTHERS THEN
      o := o || ('not ok - erro inesperado: ' || SQLSTATE || ' ' || SQLERRM);
  END;
  RETURN QUERY SELECT unnest(o);
END
$fn$;

SELECT * FROM pg_temp.r4d2_tap();
ROLLBACK;
