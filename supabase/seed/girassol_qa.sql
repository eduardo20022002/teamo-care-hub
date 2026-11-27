-- ============================================================================
-- Seed fictício "Clínica Girassol QA" (doc 60; doc 51 §4). Fatias 1 e 2.
-- 1 unidade, 8 pessoas na equipe (6 papéis), 10 pacientes, 3 famílias com conta.
-- Pré-requisito: contas criadas por scripts/qa-seed-girassol-users.mjs (que se
-- recusa a rodar contra produção). Sem essas contas este seed aborta: é a
-- trava contra rodar no banco errado. Tudo inventado e marcado "QA".
-- Idempotente: se a clínica já existe, não faz nada.
--   psql "$DEV_DB_URL" -v ON_ERROR_STOP=1 -f supabase/seed/girassol_qa.sql
-- ============================================================================
DO $seed$
DECLARE
  c  uuid := 'a0000000-0000-4000-b000-000000000001';
  u_renata uuid; u_marcos uuid; u_joice uuid; u_claudia uuid; u_lucas uuid; u_bianca uuid;
  u_henrique uuid; u_patricia uuid; u_ana uuid; u_carlos uuid; u_juliana uuid; u_lourdes uuid;
  v_parent_sha text;
  v_link_sha text;
  v_rec uuid := 'ba000000-0000-4000-b000-000000000001';
  v_mon date := date_trunc('week', current_date)::date;   -- segunda-feira desta semana
  i int;
  resp text[] := ARRAY['correta','correta','incorreta','correta','sem_resposta','correta','correta','incorreta','correta','correta'];
  dica text[] := ARRAY['gestual','independente','verbal','independente','fisica_parcial','independente','gestual','modelo','independente','independente'];
BEGIN
  IF EXISTS (SELECT 1 FROM public.clinics WHERE id = c) THEN
    RAISE NOTICE 'Girassol QA já existe; nada a fazer.'; RETURN;
  END IF;

  SELECT id INTO u_renata   FROM auth.users WHERE email = 'girassol-renata@example.com';
  SELECT id INTO u_marcos   FROM auth.users WHERE email = 'girassol-marcos@example.com';
  SELECT id INTO u_joice    FROM auth.users WHERE email = 'girassol-joice@example.com';
  SELECT id INTO u_claudia  FROM auth.users WHERE email = 'girassol-claudia@example.com';
  SELECT id INTO u_lucas    FROM auth.users WHERE email = 'girassol-lucas@example.com';
  SELECT id INTO u_bianca   FROM auth.users WHERE email = 'girassol-bianca@example.com';
  SELECT id INTO u_henrique FROM auth.users WHERE email = 'girassol-henrique@example.com';
  SELECT id INTO u_patricia FROM auth.users WHERE email = 'girassol-patricia@example.com';
  SELECT id INTO u_ana      FROM auth.users WHERE email = 'girassol-ana@example.com';
  SELECT id INTO u_carlos   FROM auth.users WHERE email = 'girassol-carlos@example.com';
  SELECT id INTO u_juliana  FROM auth.users WHERE email = 'girassol-juliana@example.com';
  SELECT id INTO u_lourdes  FROM auth.users WHERE email = 'girassol-lourdes@example.com';
  IF u_renata IS NULL OR u_lourdes IS NULL OR u_lucas IS NULL THEN
    RAISE EXCEPTION 'Contas Girassol QA ausentes: rode scripts/qa-seed-girassol-users.mjs no TEAmo - Dev antes.';
  END IF;

  -- Nome de exibição (profiles.full_name) a partir do metadado das contas QA.
  UPDATE public.profiles pr SET full_name = u.raw_user_meta_data->>'full_name'
    FROM auth.users u
   WHERE pr.id = u.id AND u.email LIKE 'girassol-%@example.com' AND coalesce(pr.full_name, '') = '';

  -- ── Clínica, equipe, salas, política ──────────────────────────────────────
  INSERT INTO public.clinics (id, name, owner_id, slug, services, address)
  VALUES (c, 'Clínica Girassol QA', u_renata, 'girassol-qa', ARRAY['aba','fono','to','psicologia'],
          '{"cidade":"Recife","uf":"PE","obs":"endereço fictício QA"}');
  INSERT INTO public.clinic_members (clinic_id, user_id, role, specialty, council_code, council_number, council_state, joined_at) VALUES
    (c, u_renata,   'coordinator',  'psicologia', 'CRP',  'QA-00001', 'PE', now()),
    (c, u_marcos,   'supervisor',   'aba',        NULL,   NULL,       NULL, now()),
    (c, u_joice,    'receptionist', NULL,         NULL,   NULL,       NULL, now()),
    (c, u_claudia,  'billing',      NULL,         NULL,   NULL,       NULL, now()),
    (c, u_lucas,    'at',           'aba',        NULL,   NULL,       NULL, now()),
    (c, u_bianca,   'therapist',    'fono',       'CRFa', 'QA-00002', 'PE', now()),
    (c, u_henrique, 'therapist',    'to',         'CREFITO', 'QA-00003', 'PE', now()),
    (c, u_patricia, 'therapist',    'psicologia', 'CRP',  'QA-00004', 'PE', now());
  INSERT INTO public.clinic_rooms (id, clinic_id, name) VALUES
    ('b1000000-0000-4000-b000-000000000001', c, 'Sala Girassol 1 (ABA)'),
    ('b1000000-0000-4000-b000-000000000002', c, 'Sala Girassol 2 (Fono)'),
    ('b1000000-0000-4000-b000-000000000003', c, 'Sala Girassol 3 (TO)');
  INSERT INTO public.clinic_attendance_policies (clinic_id, version, created_by) VALUES (c, 1, u_renata);

  -- Escalas de dica padrão (doc 62 §3.3), globais.
  INSERT INTO public.prompt_scales (clinic_id, area, name, version, levels)
  SELECT NULL, 'aba', 'Hierarquia de dicas ABA', 1,
         '["independente","gestual","modelo","verbal","fisica_parcial","fisica_total"]'
  WHERE NOT EXISTS (SELECT 1 FROM public.prompt_scales WHERE clinic_id IS NULL AND area = 'aba');
  INSERT INTO public.prompt_scales (clinic_id, area, name, version, levels)
  SELECT NULL, 'fono', 'Nível de apoio fono', 1, '["nao_realiza","apoio_total","apoio_parcial","apoio_minimo","independente"]'
  WHERE NOT EXISTS (SELECT 1 FROM public.prompt_scales WHERE clinic_id IS NULL AND area = 'fono');
  INSERT INTO public.prompt_scales (clinic_id, area, name, version, levels)
  SELECT NULL, 'to', 'Nível de assistência TO', 1, '["independente","supervisao","minima","moderada","maxima","total"]'
  WHERE NOT EXISTS (SELECT 1 FROM public.prompt_scales WHERE clinic_id IS NULL AND area = 'to');

  -- ── 10 pacientes (Davi, Sofia e Pedro são das personas P09-P11) ──────────
  INSERT INTO public.patient_profiles (id, clinic_id, child_full_name, child_birthdate, payer_type, cid, diagnosis_text,
      specialties, care_status, status, source, created_by) VALUES
    ('b2000000-0000-4000-b000-000000000001', c, 'Davi QA',   current_date - interval '5 years 2 months', 'convenio',  'F84.0', 'TEA nível 2 (QA)', ARRAY['aba','fono'], 'ativo', 'aprovado', 'manual', u_joice),
    ('b2000000-0000-4000-b000-000000000002', c, 'Sofia QA',  current_date - interval '8 years 4 months', 'particular', 'F84.0', 'TEA nível 1 (QA)', ARRAY['psicologia','to'], 'ativo', 'aprovado', 'manual', u_joice),
    ('b2000000-0000-4000-b000-000000000003', c, 'Pedro QA',  current_date - interval '4 years 1 month',  'liminar',   'F84.0', 'TEA nível 3 (QA)', ARRAY['aba','to'], 'ativo', 'aprovado', 'manual', u_joice),
    ('b2000000-0000-4000-b000-000000000004', c, 'Arthur QA', current_date - interval '6 years',          'convenio',  'F84.0', NULL, ARRAY['aba'],  'ativo', 'aprovado', 'importacao', u_joice),
    ('b2000000-0000-4000-b000-000000000005', c, 'Helena QA', current_date - interval '3 years 6 months', 'convenio',  'F84.0', NULL, ARRAY['fono'], 'ativo', 'aprovado', 'importacao', u_joice),
    ('b2000000-0000-4000-b000-000000000006', c, 'Miguel QA', current_date - interval '7 years',          'convenio',  'F84.0', NULL, ARRAY['to'],   'ativo', 'aprovado', 'importacao', u_joice),
    ('b2000000-0000-4000-b000-000000000007', c, 'Laura QA',  current_date - interval '9 years',          'particular', NULL,   NULL, ARRAY['psicologia'], 'ativo', 'aprovado', 'importacao', u_joice),
    ('b2000000-0000-4000-b000-000000000008', c, 'Theo QA',   current_date - interval '4 years 8 months', 'convenio',  'F84.0', NULL, ARRAY['aba','fono'], 'em_avaliacao', 'aprovado', 'manual', u_joice),
    ('b2000000-0000-4000-b000-000000000009', c, 'Alice QA',  current_date - interval '5 years 9 months', 'misto',     'F84.0', NULL, ARRAY['aba'],  'pausado', 'aprovado', 'manual', u_joice),
    ('b2000000-0000-4000-b000-00000000000a', c, 'Gael QA',   current_date - interval '6 years 3 months', 'convenio',  'F84.0', NULL, ARRAY['fono','to'], 'alta', 'aprovado', 'manual', u_joice);

  INSERT INTO public.patient_guardians (clinic_id, patient_id, full_name, relationship, phone, email, cpf,
      is_legal_guardian, is_financial_guardian, created_by) VALUES
    (c, 'b2000000-0000-4000-b000-000000000001', 'Ana QA',       'mae',  '+55 81 90000-0001', 'girassol-ana@example.com',     '00000000191', true, true,  u_joice),
    (c, 'b2000000-0000-4000-b000-000000000002', 'Carlos QA',    'pai',  '+55 81 90000-0002', 'girassol-carlos@example.com',  '00000000272', true, true,  u_joice),
    (c, 'b2000000-0000-4000-b000-000000000002', 'Juliana QA',   'mae',  '+55 81 90000-0003', 'girassol-juliana@example.com', NULL,          true, false, u_joice),
    (c, 'b2000000-0000-4000-b000-000000000003', 'Lourdes QA',   'avo',  '+55 81 90000-0004', 'girassol-lourdes@example.com', NULL,          true, false, u_joice);
  INSERT INTO public.patient_guardians (clinic_id, patient_id, full_name, relationship, email, is_legal_guardian, is_financial_guardian, created_by)
  SELECT c, p.id, 'Responsável ' || p.child_full_name, 'mae', 'qa-resp-' || right(p.id::text, 2) || '@example.com', true, true, u_joice
    FROM public.patient_profiles p WHERE p.clinic_id = c AND p.id::text > 'b2000000-0000-4000-b000-000000000003';

  -- Equipe por paciente (supervisão registrada).
  INSERT INTO public.patient_care_team (clinic_id, patient_id, member_user_id, care_role, specialty, created_by) VALUES
    (c, 'b2000000-0000-4000-b000-000000000001', u_lucas,    'at',         'aba',        u_renata),
    (c, 'b2000000-0000-4000-b000-000000000001', u_marcos,   'supervisor', 'aba',        u_renata),
    (c, 'b2000000-0000-4000-b000-000000000001', u_bianca,   'terapeuta',  'fono',       u_renata),
    (c, 'b2000000-0000-4000-b000-000000000002', u_patricia, 'terapeuta',  'psicologia', u_renata),
    (c, 'b2000000-0000-4000-b000-000000000002', u_henrique, 'terapeuta',  'to',         u_renata),
    (c, 'b2000000-0000-4000-b000-000000000003', u_lucas,    'at',         'aba',        u_renata),
    (c, 'b2000000-0000-4000-b000-000000000003', u_marcos,   'supervisor', 'aba',        u_renata),
    (c, 'b2000000-0000-4000-b000-000000000003', u_henrique, 'terapeuta',  'to',         u_renata),
    (c, 'b2000000-0000-4000-b000-000000000004', u_lucas,    'at',         'aba',        u_renata),
    (c, 'b2000000-0000-4000-b000-000000000005', u_bianca,   'terapeuta',  'fono',       u_renata),
    (c, 'b2000000-0000-4000-b000-000000000006', u_henrique, 'terapeuta',  'to',         u_renata),
    (c, 'b2000000-0000-4000-b000-000000000007', u_patricia, 'terapeuta',  'psicologia', u_renata),
    (c, 'b2000000-0000-4000-b000-000000000008', u_marcos,   'supervisor', 'aba',        u_renata);

  -- ── Convênios e autorizações (fatia 2) ───────────────────────────────────
  INSERT INTO public.patient_coverages (id, clinic_id, patient_id, kind, insurer_name, plan_name, card_number, card_valid_until, judicial_order_number, created_by) VALUES
    ('b4000000-0000-4000-b000-000000000001', c, 'b2000000-0000-4000-b000-000000000001', 'convenio', 'Saúde Alfa QA',      'Alfa Família QA', 'QA0000000001', current_date + 300, NULL, u_claudia),
    ('b4000000-0000-4000-b000-000000000003', c, 'b2000000-0000-4000-b000-000000000003', 'liminar',  'Vida Beta QA',       'Beta Plus QA',    'QA0000000003', current_date + 200, 'QA-0000001-11.2026.8.17.0001', u_claudia),
    ('b4000000-0000-4000-b000-000000000004', c, 'b2000000-0000-4000-b000-000000000004', 'convenio', 'Cooperativa Gama QA', NULL,             'QA0000000004', current_date - 5,   NULL, u_claudia),
    ('b4000000-0000-4000-b000-000000000005', c, 'b2000000-0000-4000-b000-000000000005', 'convenio', 'Saúde Alfa QA',      NULL,             'QA0000000005', current_date + 100, NULL, u_claudia);

  INSERT INTO public.insurance_authorizations (id, clinic_id, patient_profile_id, coverage_id, insurance_plan, authorization_number,
      specialty, table_code, procedure_code, valid_from, valid_until, sessions_authorized, status, password, password_valid_until,
      requested_at, requested_qty, authorized_at, by_court_order, renewal_of, created_by) VALUES
    -- Davi ABA: 40 sessões (doc 62 §5.3)
    ('b5000000-0000-4000-b000-000000000001', c, 'b2000000-0000-4000-b000-000000000001', 'b4000000-0000-4000-b000-000000000001',
     'Saúde Alfa QA', 'QA-GIR-0001', 'aba', '00', 'QA-ABA-01', v_mon - 21, v_mon + 70, 40, 'ativa', 'QASENHA01', v_mon + 70,
     v_mon - 28, 40, v_mon - 22, false, NULL, u_claudia),
    -- Davi fono: autorização antiga encerrada + renovação (histórico)
    ('b5000000-0000-4000-b000-000000000002', c, 'b2000000-0000-4000-b000-000000000001', 'b4000000-0000-4000-b000-000000000001',
     'Saúde Alfa QA', 'QA-GIR-0002', 'fono', '22', '50000616', v_mon - 120, v_mon - 30, 12, 'encerrada', 'QASENHA02', v_mon - 30,
     v_mon - 125, 12, v_mon - 121, false, NULL, u_claudia),
    ('b5000000-0000-4000-b000-000000000003', c, 'b2000000-0000-4000-b000-000000000001', 'b4000000-0000-4000-b000-000000000001',
     'Saúde Alfa QA', 'QA-GIR-0003', 'fono', '22', '50000616', v_mon - 29, current_date + 10, 8, 'ativa', 'QASENHA03', current_date + 10,
     v_mon - 35, 12, v_mon - 30, false, 'b5000000-0000-4000-b000-000000000002', u_claudia),
    -- Pedro ABA por liminar
    ('b5000000-0000-4000-b000-000000000004', c, 'b2000000-0000-4000-b000-000000000003', 'b4000000-0000-4000-b000-000000000003',
     'Vida Beta QA', 'QA-GIR-0004', 'aba', '00', 'QA-ABA-01', v_mon - 60, v_mon + 120, 80, 'ativa', NULL, NULL,
     NULL, NULL, v_mon - 60, true, NULL, u_claudia);

  -- ── Agenda: recorrência + sessões (semana passada, esta e a próxima) ─────
  INSERT INTO public.clinic_recurring_schedules (id, clinic_id, patient_id, therapist_user_id, room_id, patient_name, day_of_week,
      start_time, duration_minutes, session_type, starts_on, location, specialty, created_by) VALUES
    ('b6000000-0000-4000-b000-000000000001', c, 'b2000000-0000-4000-b000-000000000001', u_lucas,    'b1000000-0000-4000-b000-000000000001', 'Davi QA',  1, '08:00', 50, 'terapeutica', v_mon - 7, 'clinica',   'aba',        u_joice),
    ('b6000000-0000-4000-b000-000000000002', c, 'b2000000-0000-4000-b000-000000000001', u_bianca,   'b1000000-0000-4000-b000-000000000002', 'Davi QA',  3, '09:00', 40, 'terapeutica', v_mon - 7, 'clinica',   'fono',       u_joice),
    ('b6000000-0000-4000-b000-000000000003', c, 'b2000000-0000-4000-b000-000000000002', u_patricia, 'b1000000-0000-4000-b000-000000000002', 'Sofia QA', 2, '16:00', 50, 'terapeutica', v_mon - 7, 'clinica',   'psicologia', u_joice),
    ('b6000000-0000-4000-b000-000000000004', c, 'b2000000-0000-4000-b000-000000000003', u_lucas,    NULL,                                   'Pedro QA', 4, '14:00', 60, 'terapeutica', v_mon - 7, 'domicilio', 'aba',        u_joice);

  INSERT INTO public.clinic_sessions (id, clinic_id, recurring_schedule_id, patient_id, patient_name, therapist_user_id, room_id,
      session_date, start_time, duration_minutes, session_type, location, specialty, insurance_authorization_id, coverage_status, created_by)
  SELECT gen_random_uuid(), c, s.id, s.patient_id, s.patient_name, s.therapist_user_id, s.room_id,
         v_mon + (w * 7) + (s.day_of_week - 1), s.start_time, s.duration_minutes, s.session_type, s.location, s.specialty,
         CASE s.specialty WHEN 'aba' THEN CASE s.patient_id WHEN 'b2000000-0000-4000-b000-000000000003'::uuid
                                                THEN 'b5000000-0000-4000-b000-000000000004'::uuid
                                                ELSE 'b5000000-0000-4000-b000-000000000001'::uuid END
                          WHEN 'fono' THEN 'b5000000-0000-4000-b000-000000000003'::uuid END,
         CASE WHEN s.specialty = 'psicologia' THEN 'nao_verificada' ELSE 'coberta' END, u_joice
    FROM public.clinic_recurring_schedules s CROSS JOIN generate_series(-1, 1) w
   WHERE s.clinic_id = c;

  -- R4-D2: particular só com aceite registrado ANTES da sessão, do responsável financeiro
  -- (Carlos QA, pai da Sofia). Seed roda como dono do banco e grava o aceite direto.
  INSERT INTO public.session_private_agreements (clinic_id, session_id, patient_id, guardian_id, agreed_at,
      agreement_channel, reason, computed_coverage, recorded_by)
  SELECT c, s.id, s.patient_id, g.id, ((v_mon - 14)::date + time '10:00') AT TIME ZONE 'America/Sao_Paulo',
         'presencial_assinado', 'Plano não cobre psicologia (QA)', 'sem_autorizacao', u_joice
    FROM public.clinic_sessions s
    JOIN public.patient_guardians g ON g.patient_id = s.patient_id AND g.is_financial_guardian AND g.clinic_id = c
   WHERE s.clinic_id = c AND s.specialty = 'psicologia';
  UPDATE public.clinic_sessions s
     SET coverage_status = 'particular', private_agreed_guardian_id = a.guardian_id, private_agreed_at = a.agreed_at,
         coverage_decided_by = u_joice, coverage_decided_at = now()
    FROM public.session_private_agreements a
   WHERE a.session_id = s.id AND s.clinic_id = c AND s.specialty = 'psicologia';

  -- Semana passada: realizadas (com horário real), uma falta com motivo.
  UPDATE public.clinic_sessions SET status = 'realizada',
         actual_start = (session_date + start_time) AT TIME ZONE 'America/Sao_Paulo',
         actual_end   = (session_date + start_time + make_interval(mins => coalesce(duration_minutes, 50))) AT TIME ZONE 'America/Sao_Paulo'
   WHERE clinic_id = c AND session_date < v_mon AND specialty <> 'fono';
  UPDATE public.clinic_sessions SET status = 'falta_justificada', absence_reason_code = 'doenca',
         absence_reason_text = 'Febre (QA)', absence_notified_by = 'familia', absence_notified_at = now() - interval '8 days',
         attendance_policy_id = (SELECT id FROM public.clinic_attendance_policies WHERE clinic_id = c AND version = 1),
         replacement_deadline = session_date + 30
   WHERE clinic_id = c AND session_date < v_mon AND specialty = 'fono';
  -- Reposição da falta, nesta semana, e uma sessão extra sem cobertura (Arthur: carteirinha vencida).
  INSERT INTO public.clinic_sessions (clinic_id, patient_id, patient_name, therapist_user_id, room_id, session_date, start_time,
      duration_minutes, session_type, location, specialty, insurance_authorization_id, replacement_of_session_id, coverage_status, created_by)
  SELECT c, s.patient_id, s.patient_name, s.therapist_user_id, s.room_id, v_mon + 4, '11:00', 40, 'reposicao', 'clinica', 'fono',
         'b5000000-0000-4000-b000-000000000003', s.id, 'coberta', u_joice
    FROM public.clinic_sessions s WHERE s.clinic_id = c AND s.status = 'falta_justificada' LIMIT 1;
  INSERT INTO public.clinic_sessions (clinic_id, patient_id, patient_name, therapist_user_id, room_id, session_date, start_time,
      duration_minutes, session_type, location, specialty, coverage_status, coverage_note, created_by) VALUES
    (c, 'b2000000-0000-4000-b000-000000000004', 'Arthur QA', u_lucas, 'b1000000-0000-4000-b000-000000000001', v_mon + 7, '10:00',
     50, 'terapeutica', 'clinica', 'aba', 'sem_cobertura', 'Carteirinha vencida; aguardando renovação (QA)', u_joice);

  -- Presença assinada só na sessão ABA do Davi (a do Pedro fica sem: conferência aponta V12).
  INSERT INTO public.session_attendance_signatures (clinic_id, session_id, method, signer_name, signer_relationship, collected_by)
  SELECT c, s.id, 'toque', 'Ana QA', 'mae', u_lucas FROM public.clinic_sessions s
   WHERE s.clinic_id = c AND s.status = 'realizada' AND s.patient_id = 'b2000000-0000-4000-b000-000000000001' AND s.specialty = 'aba';

  -- ── Metas, alvos ABA, registro com tentativas (fatia 2) ──────────────────
  INSERT INTO public.clinic_patient_goals (id, clinic_id, patient_id, area, title, domain, procedure_type, prompt_scale_id,
      prompt_hierarchy, mastery_criterion, shared_with_family, created_by) VALUES
    ('b8000000-0000-4000-b000-000000000001', c, 'b2000000-0000-4000-b000-000000000001', 'aba', 'Pedir item desejado com 1 palavra', 'Comunicação',
     'tentativa_discreta', (SELECT id FROM public.prompt_scales WHERE clinic_id IS NULL AND area = 'aba' LIMIT 1), 'mais_para_menos',
     '{"tipo":"percentual","valor":80,"sessoes_consecutivas":3}', true, u_marcos),
    ('b8000000-0000-4000-b000-000000000002', c, 'b2000000-0000-4000-b000-000000000001', 'fono', 'Nomear 10 figuras do cotidiano', 'Linguagem',
     'atividade_dirigida', NULL, NULL, '{"tipo":"frequencia","valor":10,"sessoes_consecutivas":2}', true, u_bianca),
    ('b8000000-0000-4000-b000-000000000003', c, 'b2000000-0000-4000-b000-000000000003', 'to', 'Vestir camiseta com ajuda mínima', 'AVD',
     'analise_tarefa', NULL, NULL, '{"tipo":"niveis","valor":"minima","sessoes_consecutivas":3}', false, u_henrique),
    ('b8000000-0000-4000-b000-000000000004', c, 'b2000000-0000-4000-b000-000000000002', 'psicologia', 'Esperar a vez em jogo de 2 pessoas', 'Social',
     'ensino_naturalistico', NULL, NULL, NULL, false, u_patricia);
  INSERT INTO public.aba_targets (id, clinic_id, goal_id, patient_id, description, phase, sort_order, created_by) VALUES
    ('b9000000-0000-4000-b000-000000000001', c, 'b8000000-0000-4000-b000-000000000001', 'b2000000-0000-4000-b000-000000000001', 'Água',     'ensino',     1, u_marcos),
    ('b9000000-0000-4000-b000-000000000002', c, 'b8000000-0000-4000-b000-000000000001', 'b2000000-0000-4000-b000-000000000001', 'Bola',     'linha_base', 2, u_marcos),
    ('b9000000-0000-4000-b000-000000000003', c, 'b8000000-0000-4000-b000-000000000001', 'b2000000-0000-4000-b000-000000000001', 'Biscoito', 'manutencao', 3, u_marcos);

  INSERT INTO public.clinic_session_records (id, clinic_id, session_id, patient_id, author_user_id, area, started_at, ended_at,
      common, area_data, team_note, family_summary, family_summary_status)
  SELECT v_rec, c, s.id, s.patient_id, u_lucas, 'aba', s.actual_start, s.actual_end,
         '{"procedimento":{"tipo":"tentativa_discreta","materiais":"cartões QA"},"estado_do_dia":{"sono":"bom","humor":"calmo"}}',
         '{"reforcadores":["bolha de sabão"],"abc":[]}',
         'Boa sessão (QA). Aumentou pedidos espontâneos.', 'Davi pediu água com a palavra sozinho 7 vezes hoje. Em casa, espere ele pedir antes de entregar.', 'rascunho'
    FROM public.clinic_sessions s
   WHERE s.clinic_id = c AND s.status = 'realizada' AND s.patient_id = 'b2000000-0000-4000-b000-000000000001' AND s.specialty = 'aba';
  FOR i IN 1..10 LOOP
    INSERT INTO public.aba_trials (clinic_id, record_id, target_id, trial_index, response, prompt_level)
    VALUES (c, v_rec, 'b9000000-0000-4000-b000-000000000001', i, resp[i], dica[i]);
  END LOOP;
  INSERT INTO public.session_goal_results (clinic_id, record_id, goal_id, target_id, session_status, prompt_level, correct, total)
  SELECT c, v_rec, 'b8000000-0000-4000-b000-000000000001', t.target_id, 'parcial', t.predominant_prompt, t.correct, t.total
    FROM public.summarize_aba_trials(v_rec) t;
  INSERT INTO public.clinic_session_restricted_notes (record_id, clinic_id, author_user_id, note)
  VALUES (v_rec, c, u_lucas, 'Anotação restrita de teste (QA): só o autor lê.');
  UPDATE public.clinic_session_records SET status = 'assinado', signed_at = now() - interval '6 days' WHERE id = v_rec;
  UPDATE public.clinic_session_records SET family_summary_status = 'publicado', family_summary_published_at = now() - interval '6 days'
   WHERE id = v_rec;

  -- ── Famílias: crianças, consentimento, vínculos ──────────────────────────
  SELECT text_sha256 INTO v_parent_sha FROM public.consent_terms WHERE kind = 'consentimento_parental' AND retired_at IS NULL
   ORDER BY published_at DESC LIMIT 1;

  INSERT INTO public.children (id, user_id, name, birth_date, relation, created_by_type) VALUES
    ('b3000000-0000-4000-b000-000000000001', u_ana,     'Davi QA',  current_date - interval '5 years 2 months', 'mae', 'parent'),
    ('b3000000-0000-4000-b000-000000000002', u_carlos,  'Sofia QA', current_date - interval '8 years 4 months', 'pai', 'parent'),
    ('b3000000-0000-4000-b000-000000000003', u_lourdes, 'Pedro QA', current_date - interval '4 years 1 month',  'avo', 'parent');
  IF v_parent_sha IS NOT NULL THEN
    INSERT INTO public.consent_records (user_id, child_id, term_kind, term_version, term_sha256, purpose, granted, legal_basis,
        guardian_declaration, verification_method, source)
    SELECT x.u, x.ch, 'consentimento_parental', '2026-11-27.v1', v_parent_sha, 'dados_saude_crianca', true,
           'lgpd_art11_I_art14_par1', true, 'seed_qa', 'cadastro_crianca'
      FROM (VALUES (u_ana, 'b3000000-0000-4000-b000-000000000001'::uuid), (u_carlos, 'b3000000-0000-4000-b000-000000000002'::uuid),
                   (u_lourdes, 'b3000000-0000-4000-b000-000000000003'::uuid)) x(u, ch);
  END IF;

  -- Convites: Davi e Pedro aceitos pela RPC do S4 (mesmo caminho da ServerFn); Sofia pendente.
  INSERT INTO public.patient_link_invites (clinic_id, patient_id, guardian_id, email_normalized, token_sha256, expires_at, created_by)
  SELECT c, g.patient_id, g.id, lower(g.email), encode(extensions.digest('qa-girassol-' || g.email, 'sha256'), 'hex'),
         now() + interval '7 days', u_joice
    FROM public.patient_guardians g
   WHERE g.clinic_id = c AND g.email IN ('girassol-ana@example.com','girassol-carlos@example.com','girassol-lourdes@example.com');
  SELECT text_sha256 INTO v_link_sha FROM public.consent_terms WHERE kind = 'vinculo_clinica' AND version = '2026-11-27.v1';
  IF v_link_sha IS NULL THEN
    RAISE EXCEPTION 'Termo vinculo_clinica 2026-11-27.v1 ausente: aplique a migração S4 (20261127110000) antes do seed.';
  END IF;
  PERFORM public.accept_patient_link_invite(encode(extensions.digest('qa-girassol-girassol-ana@example.com', 'sha256'), 'hex'),
    u_ana, 'girassol-ana@example.com', 'b3000000-0000-4000-b000-000000000001', '2026-11-27.v1', v_link_sha,
    '[{"purpose":"vinculo_clinica","granted":true},{"purpose":"vinculo_clinica_plano","granted":true}]'::jsonb, true, 'seed-qa', 'seed-qa');
  PERFORM public.accept_patient_link_invite(encode(extensions.digest('qa-girassol-girassol-lourdes@example.com', 'sha256'), 'hex'),
    u_lourdes, 'girassol-lourdes@example.com', 'b3000000-0000-4000-b000-000000000003', '2026-11-27.v1', v_link_sha,
    '[{"purpose":"vinculo_clinica","granted":true}]'::jsonb, true, 'seed-qa', 'seed-qa');

  -- Família do Davi confirmou a próxima sessão ABA.
  UPDATE public.clinic_sessions SET family_confirmation = 'confirmada', family_confirmed_at = now()
   WHERE id = (SELECT id FROM public.clinic_sessions WHERE clinic_id = c AND patient_id = 'b2000000-0000-4000-b000-000000000001'
                 AND specialty = 'aba' AND session_date >= current_date AND status = 'agendada' ORDER BY session_date LIMIT 1);

  RAISE NOTICE 'Girassol QA criada.';
END $seed$;
