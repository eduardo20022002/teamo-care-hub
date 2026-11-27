-- ============================================================================
-- M7 · Segurança e LGPD · Isolamento entre clínicas no banco
--   #11 #13 #14 #15 #31 (+ salas/agendas/autorizações das sessões)
--
-- As ServerFns do módulo de clínicas usam service_role, que ignora RLS. Se uma
-- delas esquecer de validar a referência, o banco aceitava ligar um registro
-- da clínica A a um paciente/entrada da fila/sala da clínica B, e o dado da
-- criança da clínica B passava a aparecer para a clínica A (PDF, grupo, link
-- público de formulário). Estes triggers recusam essa ligação para QUALQUER
-- papel, inclusive service_role. A checagem na aplicação continua sendo a
-- primeira barreira (src/lib/clinic-tenant-guards.server.ts).
--
-- Só atua em INSERT/UPDATE das colunas de referência: não reescreve dados
-- existentes. Antes de aplicar, rodar a consulta de contagem do PR (só números,
-- sem dado pessoal) para saber se já existem ligações cruzadas.
--
-- APLICAÇÃO EM PRODUÇÃO = NÍVEL C: só com aprovação explícita do fundador.
-- Teste: supabase/tests/clinic_cross_tenant_test.sql (pgTAP).
-- ============================================================================

-- Genérico: NEW.<coluna de referência> aponta para <tabela>.id e as duas linhas
-- precisam ter o mesmo clinic_id. Argumentos: (coluna, tabela referenciada).
CREATE OR REPLACE FUNCTION public.assert_same_clinic_reference()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref_id     uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  v_row_clinic uuid := (to_jsonb(NEW) ->> 'clinic_id')::uuid;
  v_ref_clinic uuid;
BEGIN
  IF v_ref_id IS NULL THEN
    RETURN NEW;
  END IF;

  EXECUTE format('SELECT clinic_id FROM public.%I WHERE id = $1', TG_ARGV[1])
    INTO v_ref_clinic
    USING v_ref_id;

  IF v_ref_clinic IS DISTINCT FROM v_row_clinic THEN
    RAISE EXCEPTION 'Referência entre clínicas bloqueada: %.% -> %',
      TG_TABLE_NAME, TG_ARGV[0], TG_ARGV[1]
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_same_clinic_reference() FROM PUBLIC, anon, authenticated;

-- clinic_group_members não tem clinic_id: compara a clínica do grupo com a do paciente.
CREATE OR REPLACE FUNCTION public.assert_group_member_same_clinic()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group_clinic   uuid;
  v_patient_clinic uuid;
BEGIN
  SELECT clinic_id INTO v_group_clinic FROM public.clinic_groups WHERE id = NEW.clinic_group_id;
  SELECT clinic_id INTO v_patient_clinic FROM public.patient_profiles WHERE id = NEW.patient_profile_id;
  IF v_group_clinic IS DISTINCT FROM v_patient_clinic THEN
    RAISE EXCEPTION 'Referência entre clínicas bloqueada: clinic_group_members'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_group_member_same_clinic() FROM PUBLIC, anon, authenticated;

-- (tabela, coluna de referência, tabela referenciada)
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('evaluation_reports',         'queue_entry_id',             'queue_entries'),             -- #14
      ('clinic_form_tokens',         'queue_entry_id',             'queue_entries'),             -- #11
      ('patient_profiles',           'queue_entry_id',             'queue_entries'),
      ('insurance_authorizations',   'patient_profile_id',         'patient_profiles'),          -- #12/#15
      ('clinic_payment_records',     'patient_profile_id',         'patient_profiles'),          -- #15
      ('clinic_recurring_schedules', 'queue_entry_id',             'queue_entries'),             -- #31
      ('clinic_recurring_schedules', 'room_id',                    'clinic_rooms'),
      ('clinic_sessions',            'room_id',                    'clinic_rooms'),
      ('clinic_sessions',            'recurring_schedule_id',      'clinic_recurring_schedules'),
      ('clinic_sessions',            'insurance_authorization_id', 'insurance_authorizations'),
      ('clinic_groups',              'room_id',                    'clinic_rooms')
    ) AS t(tbl, col, ref)
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I',
      'trg_same_clinic_' || r.col, r.tbl);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I, clinic_id ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference(%L, %L)',
      'trg_same_clinic_' || r.col, r.col, r.tbl, r.col, r.ref);
  END LOOP;
END
$$;

DROP TRIGGER IF EXISTS trg_same_clinic_group_member ON public.clinic_group_members;
CREATE TRIGGER trg_same_clinic_group_member
  BEFORE INSERT OR UPDATE OF clinic_group_id, patient_profile_id ON public.clinic_group_members
  FOR EACH ROW EXECUTE FUNCTION public.assert_group_member_same_clinic();       -- #13
