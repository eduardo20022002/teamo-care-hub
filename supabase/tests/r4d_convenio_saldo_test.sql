-- ============================================================================
-- R4-D · pgTAP · Convênio da fatia 1: saldo por senha, baixa e estorno, alertas
-- Casos de aceite 1 a 4 do doc 46 §5.3, regras V05-V07, trilha de edição,
-- vínculo sessão-autorização e isolamento entre clínicas e papéis.
--
-- Tudo roda dentro de UMA função que desfaz o próprio trabalho no fim
-- (RAISE + EXCEPTION): nada fica gravado, nem a extensão pgtap. Assim o mesmo
-- arquivo roda no CI local (scripts/test-rls.sh) e no TEAmo - Dev numa
-- única chamada SQL. Só dados fictícios "QA". Nunca rodar contra produção.
--   psql "$DEV_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/r4d_convenio_saldo_test.sql
-- ============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.r4d_convenio_tap()
RETURNS SETOF text LANGUAGE plpgsql AS $fn$
DECLARE
  o   text[] := '{}';
  -- pessoas e entidades fictícias
  u_coord_a uuid := 'd4000000-0000-4000-a000-000000000001';
  u_recep_a uuid := 'd4000000-0000-4000-a000-000000000002';
  u_fono_a  uuid := 'd4000000-0000-4000-a000-000000000003';
  u_fat_a   uuid := 'd4000000-0000-4000-a000-000000000004';
  u_coord_b uuid := 'd4000000-0000-4000-a000-000000000011';
  c_a uuid := 'd4000000-0000-4000-b000-00000000000a';
  c_b uuid := 'd4000000-0000-4000-b000-00000000000b';
  room_a uuid := 'd4000000-0000-4000-c000-00000000000a';
  room_b uuid := 'd4000000-0000-4000-c000-00000000000b';
  p_davi uuid := 'd4000000-0000-4000-d000-0000000000a1';
  p_a2   uuid := 'd4000000-0000-4000-d000-0000000000a2';
  p_b1   uuid := 'd4000000-0000-4000-d000-0000000000b1';
  a_aba  uuid := 'd4000000-0000-4000-e000-000000000001';
  a_fono uuid := 'd4000000-0000-4000-e000-000000000002';
  a_to   uuid := 'd4000000-0000-4000-e000-000000000003';
  a_a2   uuid := 'd4000000-0000-4000-e000-000000000004';
  a_b1   uuid := 'd4000000-0000-4000-e000-000000000005';
  a_late uuid := 'd4000000-0000-4000-e000-000000000006';
  a_ren  uuid := 'd4000000-0000-4000-e000-000000000007';
  t date := public.clinic_today();
  s_ids uuid[] := '{}';
  s_id uuid;
  s_ninth uuid;
  s_sched uuid;
  n int; n2 int; v_txt text; v_bool boolean; v_json jsonb;
  i int;
BEGIN
  BEGIN
    EXECUTE 'CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions';
    PERFORM set_config('search_path', 'public, extensions, pg_temp', true);
    o := o || plan(56);

    -- ── Fixtures ──────────────────────────────────────────────────────────
    -- Gatilhos do Auth desligados só onde o papel permite (CI local); no Dev o insert vai com eles.
    BEGIN
      PERFORM set_config('session_replication_role', 'replica', true);
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    INSERT INTO auth.users (id, email) VALUES
      (u_coord_a, 'qa-r4d-coord-a@example.test'), (u_recep_a, 'qa-r4d-recep-a@example.test'),
      (u_fono_a,  'qa-r4d-fono-a@example.test'),  (u_fat_a,   'qa-r4d-fat-a@example.test'),
      (u_coord_b, 'qa-r4d-coord-b@example.test');
    IF current_setting('session_replication_role') = 'replica' THEN
      PERFORM set_config('session_replication_role', 'origin', true);
    END IF;
    INSERT INTO public.clinics (id, name, owner_id) VALUES
      (c_a, 'Clínica QA R4D A', u_coord_a), (c_b, 'Clínica QA R4D B', u_coord_b);
    INSERT INTO public.clinic_members (clinic_id, user_id, role, specialty, joined_at) VALUES
      (c_a, u_coord_a, 'coordinator',  NULL,   now()),
      (c_a, u_recep_a, 'receptionist', NULL,   now()),
      (c_a, u_fono_a,  'therapist',    'fono', now()),
      (c_a, u_fat_a,   'billing',      NULL,   now()),
      (c_b, u_coord_b, 'coordinator',  NULL,   now());
    INSERT INTO public.clinic_rooms (id, clinic_id, name) VALUES (room_a, c_a, 'Sala QA R4D A'), (room_b, c_b, 'Sala QA R4D B');
    INSERT INTO public.patient_profiles (id, clinic_id, child_full_name, child_birthdate, payer_type, cid, source) VALUES
      (p_davi, c_a, 'Davi QA R4D',  '2021-09-01', 'convenio', 'F84.0', 'manual'),
      (p_a2,   c_a, 'Paciente QA R4D A2', '2020-01-01', 'convenio', 'F84.0', 'manual'),
      (p_b1,   c_b, 'Paciente QA R4D B1', '2019-01-01', 'convenio', 'F84.0', 'manual');
    INSERT INTO public.patient_care_team (clinic_id, patient_id, member_user_id, care_role, specialty) VALUES
      (c_a, p_davi, u_fono_a, 'terapeuta', 'fono');
    INSERT INTO public.insurance_authorizations (id, clinic_id, patient_profile_id, insurance_plan, authorization_number,
        specialty, valid_from, valid_until, sessions_authorized, status, password, created_by) VALUES
      (a_aba,  c_a, p_davi, 'Saúde Alfa QA', 'QA-R4D-ABA',  'aba',  t - 30, t + 60, 40, 'ativa', 'QASENHA-ABA', u_coord_a),
      (a_fono, c_a, p_davi, 'Saúde Alfa QA', 'QA-R4D-FONO', 'fono', t - 30, t + 60,  8, 'ativa', 'QASENHA-FONO', u_coord_a),
      (a_to,   c_a, p_davi, 'Saúde Alfa QA', 'QA-R4D-TO',   'to',   t - 30, t + 30,  8, 'ativa', 'QASENHA-TO', u_coord_a),
      (a_a2,   c_a, p_a2,   'Saúde Alfa QA', 'QA-R4D-A2',   'fono', t - 30, t + 60,  8, 'ativa', NULL, u_coord_a),
      (a_b1,   c_b, p_b1,   'Vida Beta QA',  'QA-R4D-B1',   'fono', t - 30, t + 60,  8, 'ativa', NULL, u_coord_b),
      (a_late, c_a, p_a2,   'Saúde Alfa QA', 'QA-R4D-LATE', 'to',   t - 30, t + 10,  4, 'ativa', NULL, u_coord_a);

    -- 3 sessões de fono do Davi, agendadas no passado e depois marcadas como realizadas
    FOR i IN 1..3 LOOP
      INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
          session_date, start_time, status, insurance_authorization_id)
      VALUES (c_a, u_fono_a, room_a, 'Davi QA R4D', p_davi, 'fono', t - 20 + i, '09:00', 'agendada', a_fono)
      RETURNING id INTO s_id;
      s_ids := s_ids || s_id;
    END LOOP;
    -- 1 sessão de ABA agendada (não deve mexer no saldo de fono)
    INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
        session_date, start_time, status, insurance_authorization_id)
    VALUES (c_a, u_fono_a, room_a, 'Davi QA R4D', p_davi, 'aba', t + 2, '08:00', 'agendada', a_aba);

    -- ── Caso 1: saldo por especialidade (CO-01) ───────────────────────────
    UPDATE public.clinic_sessions SET status = 'realizada' WHERE id = ANY (s_ids);
    o := o || is((SELECT sessions_remaining FROM v_authorization_balance WHERE authorization_id = a_fono), 5,
                 'caso 1: 3 fono realizadas deixam fono em 5 de 8');
    o := o || is((SELECT sessions_remaining FROM v_authorization_balance WHERE authorization_id = a_aba), 40,
                 'caso 1: ABA fica em 40 (inalterada)');
    o := o || is((SELECT sessions_remaining FROM v_authorization_balance WHERE authorization_id = a_to), 8,
                 'caso 1: TO fica em 8 (inalterada)');
    o := o || is((SELECT sessions_scheduled FROM v_authorization_balance WHERE authorization_id = a_aba), 1,
                 'caso 1: a ABA agendada conta como agendada, não como realizada');

    -- ── Caso 2: estorno sem contador (CO-11) ──────────────────────────────
    UPDATE public.clinic_sessions SET status = 'falta_justificada', absence_reason_code = 'doenca'
     WHERE id = s_ids[3];
    o := o || is((SELECT sessions_remaining FROM v_authorization_balance WHERE authorization_id = a_fono), 6,
                 'caso 2: desfazer uma realizada devolve o saldo na hora (6 de 8)');
    o := o || is((SELECT count(*)::int FROM clinic_sessions WHERE id = ANY (s_ids)), 3,
                 'caso 2: nenhuma sessão é apagada no estorno');
    UPDATE public.clinic_sessions SET status = 'realizada', absence_reason_code = NULL WHERE id = s_ids[3];
    o := o || is((SELECT sessions_remaining FROM v_authorization_balance WHERE authorization_id = a_fono), 5,
                 'caso 2: marcar de novo como realizada baixa de novo (5 de 8)');
    o := o || is((SELECT legacy_divergent FROM v_authorization_balance WHERE authorization_id = a_fono), false,
                 'R5: o contador legado não diverge da view');

    -- ── Caso 4: exceder o saldo (CO-09, V07) ──────────────────────────────
    FOR i IN 4..9 LOOP
      INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
          session_date, start_time, status, insurance_authorization_id)
      VALUES (c_a, u_fono_a, room_a, 'Davi QA R4D', p_davi, 'fono', t - 20 + i, '09:00', 'realizada', a_fono)
      RETURNING id INTO s_id;
      s_ids := s_ids || s_id;
    END LOOP;
    s_ninth := s_ids[9];
    o := o || is((SELECT sessions_remaining FROM v_authorization_balance WHERE authorization_id = a_fono), 0,
                 'caso 4: com 9 realizadas de 8, o saldo mostra 0');
    o := o || is((SELECT sessions_over FROM v_authorization_balance WHERE authorization_id = a_fono), 1,
                 'caso 4: 1 sessão acima do autorizado');
    o := o || is((SELECT coverage FROM v_session_coverage WHERE session_id = s_ninth), 'acima_do_autorizado',
                 'caso 4 (V07): a 9ª realizada fica acima do autorizado');
    o := o || is((SELECT billable FROM v_session_coverage WHERE session_id = s_ninth), false,
                 'caso 4: a 9ª fica não faturável');
    o := o || is((SELECT position_in_authorization FROM v_session_coverage WHERE session_id = s_ninth)::int, 9,
                 'caso 4: a 9ª tem posição 9 na senha');
    o := o || is((SELECT count(*)::int FROM v_session_coverage WHERE authorization_id = a_fono AND billable), 8,
                 'caso 4: as 8 primeiras continuam faturáveis');
    o := o || is((SELECT count(*)::int FROM clinic_sessions WHERE id = ANY (s_ids)), 9,
                 'caso 4: nenhuma sessão é apagada');
    o := o || is((SELECT situation FROM v_authorization_balance WHERE authorization_id = a_fono), 'esgotada',
                 'caso 4: a senha aparece como esgotada');
    -- uma agendada depois disso já aparece como "sem cobertura" (projeção)
    INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
        session_date, start_time, status, insurance_authorization_id)
    VALUES (c_a, u_fono_a, room_a, 'Davi QA R4D', p_davi, 'fono', t + 3, '09:00', 'agendada', a_fono)
    RETURNING id INTO s_sched;
    o := o || is((SELECT coverage FROM v_session_coverage WHERE session_id = s_sched), 'acima_do_autorizado',
                 'caso 4: a próxima agendada já aparece acima do autorizado');
    -- estorno da 9ª devolve a cobertura das 8
    UPDATE public.clinic_sessions SET status = 'falta_nao_justificada', absence_reason_code = 'sem_aviso' WHERE id = s_ninth;
    o := o || is((SELECT sessions_over FROM v_authorization_balance WHERE authorization_id = a_fono), 0,
                 'caso 2+4: desfazer a 9ª zera o excedente');
    o := o || is((SELECT coverage FROM v_session_coverage WHERE session_id = s_ninth), 'nao_se_aplica',
                 'caso 2+4: a sessão desfeita sai da conta');
    UPDATE public.clinic_sessions SET status = 'realizada', absence_reason_code = NULL WHERE id = s_ninth;

    -- ── V05 e V06 ─────────────────────────────────────────────────────────
    INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
        session_date, start_time, status, insurance_authorization_id)
    VALUES (c_a, u_fono_a, room_a, 'Davi QA R4D', p_davi, 'to', t - 2, '15:00', 'realizada', NULL)
    RETURNING id INTO s_id;
    o := o || is((SELECT coverage FROM v_session_coverage WHERE session_id = s_id), 'sem_autorizacao',
                 'V05: realizada sem senha fica sem autorização');
    INSERT INTO public.clinic_sessions (clinic_id, therapist_user_id, room_id, patient_name, patient_id, specialty,
        session_date, start_time, status, insurance_authorization_id)
    VALUES (c_a, u_fono_a, room_a, 'Davi QA R4D', p_davi, 'to', t - 31, '15:00', 'realizada', a_to)
    RETURNING id INTO s_id;
    o := o || is((SELECT coverage FROM v_session_coverage WHERE session_id = s_id), 'fora_da_validade',
                 'V06: realizada antes do início da senha fica fora da validade');
    o := o || is((SELECT sessions_remaining FROM v_authorization_balance WHERE authorization_id = a_to), 8,
                 'V06: sessão fora da validade não consome saldo');

    -- ── Vínculo sessão-autorização ────────────────────────────────────────
    BEGIN
      UPDATE public.clinic_sessions SET insurance_authorization_id = a_aba WHERE id = s_ids[1];
      o := o || ok(false, 'vínculo: senha de outra especialidade é recusada');
    EXCEPTION WHEN check_violation THEN
      o := o || ok(true, 'vínculo: senha de outra especialidade é recusada');
    END;
    BEGIN
      UPDATE public.clinic_sessions SET insurance_authorization_id = a_a2 WHERE id = s_ids[1];
      o := o || ok(false, 'vínculo: senha de outra criança é recusada');
    EXCEPTION WHEN check_violation THEN
      o := o || ok(true, 'vínculo: senha de outra criança é recusada');
    END;
    BEGIN
      UPDATE public.clinic_sessions SET insurance_authorization_id = a_b1 WHERE id = s_ids[1];
      o := o || ok(false, 'vínculo: senha de outra clínica é recusada');
    EXCEPTION WHEN OTHERS THEN
      o := o || ok(true, 'vínculo: senha de outra clínica é recusada');
    END;
    o := o || is((SELECT insurance_authorization_id FROM clinic_sessions WHERE id = s_ids[1]), a_fono,
                 'vínculo: a sessão continua na senha certa');

    -- ── Caso 3: alertas por job, sem duplicar (CO-06) ─────────────────────
    -- O job não roda nesta transação além das chamadas abaixo; ler a view não grava.
    PERFORM count(*) FROM v_authorization_balance;
    PERFORM count(*) FROM v_session_coverage;
    o := o || is((SELECT count(*)::int FROM insurance_authorization_alerts WHERE clinic_id = c_a), 0,
                 'caso 3: consultar saldo e cobertura não grava alerta');
    n := public.generate_insurance_alerts(t);
    o := o || is((SELECT kind FROM insurance_authorization_alerts WHERE authorization_id = a_to), 'vence_30',
                 'caso 3: senha que vence em 30 dias ganha a tarefa do marco de 30');
    o := o || is((SELECT kind FROM insurance_authorization_alerts WHERE authorization_id = a_late), 'vence_15',
                 'caso 3: senha vista com 10 dias ganha só o marco de 15 (sem disparar o de 30)');
    o := o || is((SELECT count(*)::int FROM insurance_authorization_alerts
                   WHERE authorization_id = a_fono AND kind = 'saldo_esgotado'), 1,
                 'caso 4: saldo esgotado cria a tarefa Renovar');
    n2 := public.generate_insurance_alerts(t);
    o := o || is(n2, 0, 'caso 3: rodar o job de novo no mesmo dia não cria nada');
    PERFORM public.generate_insurance_alerts(t + 15);
    PERFORM public.generate_insurance_alerts(t + 15);
    PERFORM public.generate_insurance_alerts(t + 23);
    PERFORM public.generate_insurance_alerts(t + 24);
    o := o || is((SELECT count(*)::int FROM insurance_authorization_alerts WHERE authorization_id = a_to), 3,
                 'caso 3: 30, 15 e 7 dias: exatamente 3 tarefas para a senha de TO');
    o := o || is((SELECT array_agg(kind ORDER BY kind) FROM insurance_authorization_alerts WHERE authorization_id = a_to),
                 ARRAY['vence_15','vence_30','vence_7'], 'caso 3: uma tarefa por marco');

    -- ── Renovação: linha nova, nada sobrescrito (CO-13) ───────────────────
    INSERT INTO public.insurance_authorizations (id, clinic_id, patient_profile_id, insurance_plan, authorization_number,
        specialty, valid_from, valid_until, sessions_authorized, status, renewal_of, created_by)
    VALUES (a_ren, c_a, p_davi, 'Saúde Alfa QA', 'QA-R4D-TO-2', 'to', t + 31, t + 120, 12, 'ativa', a_to, u_coord_a);
    o := o || is((SELECT sessions_authorized FROM insurance_authorizations WHERE id = a_to), 8,
                 'renovação: a autorização anterior continua com 8');
    o := o || is((SELECT renewed_by FROM v_authorization_balance WHERE authorization_id = a_to), a_ren,
                 'renovação: a anterior aponta para a nova');
    PERFORM public.generate_insurance_alerts(t + 24);
    o := o || is((SELECT count(*)::int FROM insurance_authorization_alerts WHERE authorization_id = a_to AND resolved_at IS NULL), 0,
                 'renovação: as tarefas da senha renovada são fechadas pelo job');

    -- ── Trilha de edição ──────────────────────────────────────────────────
    UPDATE public.insurance_authorizations SET sessions_authorized = 10, password = 'QANOVA', updated_by = u_coord_a
     WHERE id = a_fono;
    SELECT changed_fields INTO v_json FROM insurance_authorization_edits
     WHERE authorization_id = a_fono AND action = 'editada' ORDER BY changed_at DESC LIMIT 1;
    o := o || is(v_json -> 'sessions_authorized' ->> 'de', '8', 'trilha: guarda o valor anterior da quantidade');
    o := o || is(v_json -> 'sessions_authorized' ->> 'para', '10', 'trilha: guarda o valor novo da quantidade');
    o := o || is(v_json ->> 'password', 'alterada', 'trilha: registra que a senha mudou');
    o := o || ok(position('QANOVA' IN v_json::text) = 0 AND position('QASENHA' IN v_json::text) = 0,
                 'trilha: o valor da senha nunca vai para a trilha');
    o := o || is((SELECT action FROM insurance_authorization_edits WHERE authorization_id = a_ren), 'renovada',
                 'trilha: a renovação fica registrada como renovada');
    BEGIN
      DELETE FROM public.insurance_authorization_edits WHERE authorization_id = a_fono;
      o := o || ok(false, 'trilha: não pode ser apagada');
    EXCEPTION WHEN insufficient_privilege THEN
      o := o || ok(true, 'trilha: não pode ser apagada');
    END;
    UPDATE public.insurance_authorizations SET sessions_authorized = 8, password = 'QASENHA-FONO' WHERE id = a_fono;

    -- ── Isolamento e papéis (RLS) ─────────────────────────────────────────
    -- coordenação da clínica B não vê nada da A
    BEGIN
      PERFORM set_config('request.jwt.claims', json_build_object('sub', u_coord_b, 'role', 'authenticated')::text, true);
      EXECUTE 'SET LOCAL ROLE authenticated';
      SELECT count(*) INTO n FROM v_authorization_balance WHERE clinic_id = c_a;
      SELECT count(*) INTO n2 FROM v_session_coverage WHERE clinic_id = c_a;
      SELECT count(*) + n2 INTO n2 FROM insurance_authorization_alerts WHERE clinic_id = c_a;
      SELECT count(*) + n2 INTO n2 FROM insurance_authorization_edits WHERE clinic_id = c_a;
      SELECT count(*) INTO i FROM v_authorization_balance WHERE clinic_id = c_b;
      EXECUTE 'RESET ROLE';
    END;
    o := o || is(n, 0, 'isolamento: a clínica B não vê o saldo da clínica A');
    o := o || is(n2, 0, 'isolamento: a clínica B não vê sessões, alertas nem trilha da clínica A');
    o := o || is(i, 1, 'isolamento: a clínica B vê o próprio saldo');

    -- coordenação A vê saldo, alertas e trilha
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u_coord_a, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO n FROM v_authorization_balance WHERE clinic_id = c_a;
    SELECT count(*) INTO n2 FROM insurance_authorization_alerts WHERE clinic_id = c_a;
    SELECT count(*) INTO i FROM insurance_authorization_edits WHERE clinic_id = c_a;
    EXECUTE 'RESET ROLE';
    o := o || is(n, 6, 'coordenação: vê as 6 autorizações da clínica');
    o := o || ok(n2 > 0, 'coordenação: vê os alertas da clínica');
    o := o || ok(i > 0, 'coordenação: vê a trilha da clínica');

    -- recepção: vê saldo e validade, não vê alertas de convênio nem trilha
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u_recep_a, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO n FROM v_authorization_balance WHERE clinic_id = c_a;
    SELECT count(*) INTO n2 FROM insurance_authorization_alerts WHERE clinic_id = c_a;
    SELECT count(*) + n2 INTO n2 FROM insurance_authorization_edits WHERE clinic_id = c_a;
    EXECUTE 'RESET ROLE';
    o := o || is(n, 6, 'recepção: vê saldo e validade');
    o := o || is(n2, 0, 'recepção: não vê alertas de convênio nem trilha');

    -- terapeuta: só o paciente da equipe dele
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u_fono_a, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(DISTINCT patient_id) INTO n FROM v_authorization_balance WHERE clinic_id = c_a;
    EXECUTE 'RESET ROLE';
    o := o || is(n, 1, 'terapeuta: vê só o saldo do paciente da própria equipe');

    -- authenticated não cria alerta nem roda o job; anon não lê nada
    BEGIN
      PERFORM set_config('request.jwt.claims', json_build_object('sub', u_coord_a, 'role', 'authenticated')::text, true);
      EXECUTE 'SET LOCAL ROLE authenticated';
      INSERT INTO insurance_authorization_alerts (clinic_id, authorization_id, patient_id, kind, due_date)
      VALUES (c_a, a_aba, p_davi, 'vence_7', t);
      EXECUTE 'RESET ROLE';
      o := o || ok(false, 'RLS: authenticated não grava alerta (só o job)');
    EXCEPTION WHEN insufficient_privilege THEN
      o := o || ok(true, 'RLS: authenticated não grava alerta (só o job)');
    END;
    o := o || ok(NOT has_function_privilege('authenticated', 'public.generate_insurance_alerts(date)', 'EXECUTE')
             AND NOT has_function_privilege('anon', 'public.generate_insurance_alerts(date)', 'EXECUTE'),
                 'job: anon e authenticated não executam generate_insurance_alerts');
    o := o || ok(NOT has_table_privilege('anon', 'public.v_authorization_balance', 'SELECT')
             AND NOT has_table_privilege('anon', 'public.v_session_coverage', 'SELECT')
             AND NOT has_table_privilege('anon', 'public.insurance_authorization_alerts', 'SELECT')
             AND NOT has_table_privilege('anon', 'public.insurance_authorization_edits', 'SELECT'),
                 'anon: sem leitura em views, alertas e trilha');
    o := o || is((SELECT count(*)::int FROM pg_policies
                    WHERE tablename IN ('insurance_authorization_alerts','insurance_authorization_edits')
                      AND roles <> '{authenticated}'), 0,
                 'RLS: todas as policies novas são TO authenticated');
    o := o || ok((SELECT bool_and(NOT has_function_privilege('anon', p.oid, 'EXECUTE'))
                    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
                   WHERE ns.nspname = 'public' AND p.prosecdef
                     AND p.proname IN ('generate_insurance_alerts','log_insurance_authorization_edit',
                                       'assert_session_authorization_match')),
                 'SECURITY DEFINER novas: nenhuma executável por anon');

    o := o || ARRAY(SELECT * FROM finish());
    RAISE EXCEPTION 'r4d_rollback';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM <> 'r4d_rollback' THEN
        o := o || ('not ok - erro inesperado: ' || SQLERRM);
      END IF;
    WHEN OTHERS THEN
      o := o || ('not ok - erro inesperado: ' || SQLSTATE || ' ' || SQLERRM);
  END;
  RETURN QUERY SELECT unnest(o);
END
$fn$;

SELECT * FROM pg_temp.r4d_convenio_tap();
ROLLBACK;
