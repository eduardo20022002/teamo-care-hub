-- Teste de fumaça S2 no TEAmo - Dev (lrbpuznfwqzhqudptnyj). NUNCA rodar em produção.
-- Usa o seed QA do Dev, troca de papel como o PostgREST (SET ROLE + request.jwt.claims)
-- e termina com RAISE para desfazer tudo (nada fica gravado). O relatório vem na mensagem do erro.
DO $$
DECLARE
  rep text := '';
  v_clinic uuid; v_coord uuid; v_parent uuid; v_child uuid; v_other uuid; v_care uuid;
  v_n int; v_b boolean; v_txt text; r record; errs text; v_inv uuid := gen_random_uuid();
BEGIN

  SELECT cm.clinic_id, cm.user_id INTO v_clinic, v_coord FROM public.clinic_members cm
   WHERE cm.role = 'coordinator' AND cm.joined_at IS NOT NULL LIMIT 1;
  SELECT c.user_id, c.id INTO v_parent, v_child FROM public.children c
   JOIN public.profiles p ON p.id = c.user_id AND p.user_type = 'parent' LIMIT 1;
  SELECT p.id INTO v_other FROM public.profiles p WHERE p.user_type = 'parent' AND p.id <> v_parent
   AND NOT EXISTS (SELECT 1 FROM public.clinic_members m WHERE m.user_id = p.id) LIMIT 1;
  SELECT p.id INTO v_care FROM public.profiles p WHERE p.user_type = 'parent' AND p.id NOT IN (v_parent, v_other) LIMIT 1;
  INSERT INTO public.care_invites (id, owner_id, child_id, invitee_email, invitee_alias, relation, role, status, expires_at, token_hash)
  VALUES (v_inv, v_parent, v_child, 'qa-s2-cuidador@example.test', 'QA S2', 'avo_materno', 'viewer', 'approved', now() + interval '1 day', md5(random()::text));
  INSERT INTO public.care_access (owner_id, caregiver_id, child_id, invite_id, role, relation, alias, status)
  VALUES (v_parent, v_care, v_child, v_inv, 'viewer', 'avo_materno', 'QA S2', 'active');

  -- ── anon ──
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN PERFORM public.is_clinic_member(v_clinic); rep := rep || E'\nanon executa is_clinic_member: SIM';
  EXCEPTION WHEN insufficient_privilege THEN rep := rep || E'\nanon executa is_clinic_member: NAO (42501)'; END;
  BEGIN PERFORM public.has_care_access(v_child); rep := rep || E'\nanon executa has_care_access: SIM';
  EXCEPTION WHEN insufficient_privilege THEN rep := rep || E'\nanon executa has_care_access: NAO (42501)'; END;
  BEGIN PERFORM public.schedule_agenda_notifications(); rep := rep || E'\nanon executa schedule_agenda_notifications: SIM';
  EXCEPTION WHEN insufficient_privilege THEN rep := rep || E'\nanon executa schedule_agenda_notifications: NAO (42501)'; END;
  errs := '';
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind IN ('r','v') LOOP
    BEGIN EXECUTE format('SELECT count(*) FROM public.%I', r.relname);
    EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM ILIKE '%function%' THEN errs := errs || r.relname || ' '; END IF; END;
  END LOOP;
  rep := rep || E'\nanon: tabelas com erro de permissão de função: [' || errs || ']';
  SELECT count(*) INTO v_n FROM public.children; rep := rep || E'\nanon lê crianças: ' || v_n;
  RESET ROLE;

  -- ── authenticated: estranho ──
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN PERFORM public.schedule_agenda_notifications(); rep := rep || E'\nlogado executa schedule_agenda_notifications: SIM';
  EXCEPTION WHEN insufficient_privilege THEN rep := rep || E'\nlogado executa schedule_agenda_notifications: NAO (42501)'; END;
  BEGIN PERFORM public.calculate_queue_priority(); rep := rep || E'\nlogado chama função de gatilho: SIM';
  EXCEPTION WHEN insufficient_privilege THEN rep := rep || E'\nlogado chama função de gatilho: NAO (42501)';
            WHEN others THEN rep := rep || E'\nlogado chama função de gatilho: executável (' || SQLSTATE || ')'; END;
  SELECT public.is_clinic_member(v_clinic) INTO v_b; rep := rep || E'\nestranho is_clinic_member: ' || v_b;
  SELECT count(*) INTO v_n FROM public.queue_entries; rep := rep || E'\nestranho lê fila: ' || v_n;
  SELECT count(*) INTO v_n FROM public.children; rep := rep || E'\nestranho lê crianças de outros: ' || v_n;
  errs := '';
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind IN ('r','v') LOOP
    BEGIN EXECUTE format('SELECT count(*) FROM public.%I', r.relname);
    EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM ILIKE '%function%' THEN errs := errs || r.relname || ' '; END IF; END;
  END LOOP;
  rep := rep || E'\nestranho: tabelas com erro de permissão de função: [' || errs || ']';
  RESET ROLE;

  -- ── authenticated: cuidador (has_care_access dentro da policy) ──
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_care, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO v_n FROM public.children WHERE id = v_child; rep := rep || E'\ncuidador lê a criança: ' || v_n;
  RESET ROLE;

  -- ── authenticated: responsável ──
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_parent, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO v_n FROM public.children; rep := rep || E'\nresponsável lê as próprias crianças: ' || v_n;
  BEGIN
    INSERT INTO public.attendance_records (user_id, child_id, professional_name, category, content, record_date)
    VALUES (v_parent, v_child, 'Prof QA', 'geral', 'Registro QA S2', current_date);
    rep := rep || E'\nresponsável grava registro (gatilho de limite dispara): OK';
  EXCEPTION WHEN others THEN rep := rep || E'\nresponsável grava registro: ' || SQLSTATE || ' ' || left(SQLERRM, 80); END;
  BEGIN UPDATE public.profiles SET is_admin = true WHERE id = v_parent; rep := rep || E'\nautopromoção a admin: PASSOU (ruim)';
  EXCEPTION WHEN others THEN rep := rep || E'\nautopromoção a admin bloqueada: ' || SQLSTATE; END;
  RESET ROLE;

  -- ── authenticated: coordenador ──
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_coord, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO v_n FROM public.queue_entries; rep := rep || E'\ncoordenador lê a fila: ' || v_n;
  BEGIN UPDATE public.clinics SET name = name || ' ' WHERE id = v_clinic; GET DIAGNOSTICS v_n = ROW_COUNT;
    rep := rep || E'\ncoordenador atualiza a clínica: ' || v_n || ' linha';
  EXCEPTION WHEN others THEN rep := rep || E'\ncoordenador atualiza a clínica: ' || SQLSTATE; END;
  BEGIN UPDATE public.clinics SET clinic_plan = CASE WHEN clinic_plan = 'premium' THEN 'free' ELSE 'premium' END WHERE id = v_clinic;
    rep := rep || E'\ntroca de plano pela API: PASSOU (ruim)';
  EXCEPTION WHEN others THEN rep := rep || E'\ntroca de plano pela API bloqueada: ' || SQLSTATE; END;
  RESET ROLE;

  -- ── service_role (formulário público da fila) e dono (pg_cron) ──
  EXECUTE 'SET LOCAL ROLE service_role';
  INSERT INTO public.queue_entries (clinic_id, child_name, child_birthdate, responsavel_nome, responsavel_email, factor_a)
  VALUES (v_clinic, 'Criança QA S2', '2021-01-01', 'Resp QA S2', 'qa-s2@example.test', '{"sem_servico_atual":true}')
  RETURNING priority_tier INTO v_txt;
  rep := rep || E'\nformulário público (service_role) grava e calcula prioridade: ' || coalesce(v_txt, 'NULL');
  SELECT count(*) INTO v_n FROM public.queue_history h JOIN public.queue_entries q ON q.id = h.entry_id
   WHERE q.responsavel_email = 'qa-s2@example.test';
  rep := rep || E'\nhistórico de prioridade gravado: ' || v_n;
  BEGIN PERFORM public.schedule_agenda_notifications(); rep := rep || E'\nservice_role executa agendador: OK';
  EXCEPTION WHEN others THEN rep := rep || E'\nservice_role executa agendador: ' || SQLSTATE; END;
  RESET ROLE;
  BEGIN PERFORM public.schedule_agenda_notifications(); rep := rep || E'\ndono (pg_cron) executa agendador: OK';
  EXCEPTION WHEN others THEN rep := rep || E'\ndono executa agendador: ' || SQLSTATE; END;

  RAISE EXCEPTION 'RELATORIO_S2 (tudo desfeito)%', rep;
END $$;
