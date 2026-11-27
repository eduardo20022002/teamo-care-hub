-- ============================================================================
-- R3-51 · Fatia 1 · Agenda com paciente real, recorrência, local e status
--
-- - clinic_recurring_schedules / clinic_sessions / clinic_replacements ganham
--   patient_id (paciente da clínica), local e especialidade; patient_name vira
--   legado (linhas antigas).
-- - Status: realizada, falta com motivo (justificada / não justificada),
--   cancelada pela clínica ou pelo terapeuta; reposição = session_type
--   'reposicao' + replacement_of_session_id; "sem cobertura" = coverage_status.
-- - Política de falta/reposição versionada por clínica; cada falta guarda a
--   versão vigente (mesa/R2 Clínica §4 resp. 4).
-- - Histórico de status append-only (trocar realizada -> falta não sobrescreve).
-- - Terapeuta/AT só veem as próprias sessões e as dos pacientes da sua equipe.
-- Só TEAmo - Dev até aprovação (produção = nível C).
-- ============================================================================

-- ── 1. Política de falta e reposição (versionada) ───────────────────────────
CREATE TABLE IF NOT EXISTS public.clinic_attendance_policies (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id                   uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  version                     integer NOT NULL CHECK (version > 0),
  replacement_deadline_days   integer NOT NULL DEFAULT 30 CHECK (replacement_deadline_days BETWEEN 0 AND 180),
  min_notice_hours            integer NOT NULL DEFAULT 24 CHECK (min_notice_hours BETWEEN 0 AND 168),
  family_absence_grants_replacement boolean NOT NULL DEFAULT true,
  replacement_consumes_quota  boolean NOT NULL DEFAULT true,
  valid_from                  timestamptz NOT NULL DEFAULT now(),
  created_by                  uuid REFERENCES auth.users(id),
  created_at                  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, version)
);

-- ── 2. Recorrência ──────────────────────────────────────────────────────────
ALTER TABLE public.clinic_recurring_schedules
  ADD COLUMN IF NOT EXISTS patient_id uuid REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS location   text NOT NULL DEFAULT 'clinica'
                                      CHECK (location IN ('clinica','domicilio','escola','online')),
  ADD COLUMN IF NOT EXISTS specialty  text CHECK (specialty IS NULL OR specialty IN
      ('aba','fono','to','psicologia','fisioterapia','psicomotricidade','musicoterapia','psicopedagogia','outra')),
  ADD COLUMN IF NOT EXISTS location_note text CHECK (location_note IS NULL OR length(location_note) <= 200),
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id);
ALTER TABLE public.clinic_recurring_schedules ALTER COLUMN room_id DROP NOT NULL;
ALTER TABLE public.clinic_recurring_schedules DROP CONSTRAINT IF EXISTS crs_room_when_clinic;
ALTER TABLE public.clinic_recurring_schedules ADD CONSTRAINT crs_room_when_clinic
  CHECK (location <> 'clinica' OR room_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS crs_patient_idx ON public.clinic_recurring_schedules (patient_id) WHERE active;

-- ── 3. Sessões ──────────────────────────────────────────────────────────────
ALTER TABLE public.clinic_sessions
  ADD COLUMN IF NOT EXISTS patient_id   uuid REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS location     text NOT NULL DEFAULT 'clinica'
                                        CHECK (location IN ('clinica','domicilio','escola','online')),
  ADD COLUMN IF NOT EXISTS location_note text CHECK (location_note IS NULL OR length(location_note) <= 200),
  ADD COLUMN IF NOT EXISTS specialty    text CHECK (specialty IS NULL OR specialty IN
      ('aba','fono','to','psicologia','fisioterapia','psicomotricidade','musicoterapia','psicopedagogia','outra')),
  -- cobertura: definida pelo servidor ao agendar/marcar (fatia 2 automatiza)
  ADD COLUMN IF NOT EXISTS coverage_status text NOT NULL DEFAULT 'nao_verificada'
      CHECK (coverage_status IN ('nao_verificada','coberta','sem_cobertura','particular','pendente_autorizacao')),
  ADD COLUMN IF NOT EXISTS coverage_note text CHECK (coverage_note IS NULL OR length(coverage_note) <= 300),
  -- falta com motivo (lista curta + texto; doc 51 §1.3)
  ADD COLUMN IF NOT EXISTS absence_reason_code text CHECK (absence_reason_code IS NULL OR absence_reason_code IN
      ('doenca','consulta_medica','compromisso_familiar','transporte','clima','escola','sem_aviso',
       'terapeuta_ausente','clinica_cancelou','outro')),
  ADD COLUMN IF NOT EXISTS absence_reason_text text CHECK (absence_reason_text IS NULL OR length(absence_reason_text) <= 300),
  ADD COLUMN IF NOT EXISTS absence_notified_at timestamptz,
  ADD COLUMN IF NOT EXISTS absence_notified_by text CHECK (absence_notified_by IS NULL OR absence_notified_by IN
      ('familia','clinica','terapeuta')),
  ADD COLUMN IF NOT EXISTS attendance_policy_id uuid REFERENCES public.clinic_attendance_policies(id),
  ADD COLUMN IF NOT EXISTS replacement_of_session_id uuid REFERENCES public.clinic_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS replacement_deadline date,
  ADD COLUMN IF NOT EXISTS actual_start timestamptz,
  ADD COLUMN IF NOT EXISTS actual_end   timestamptz,
  ADD COLUMN IF NOT EXISTS status_changed_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS status_changed_at timestamptz,
  -- confirmação da família (gravada só por ServerFn da família)
  ADD COLUMN IF NOT EXISTS family_confirmation text NOT NULL DEFAULT 'pendente'
      CHECK (family_confirmation IN ('pendente','confirmada','nao_vai')),
  ADD COLUMN IF NOT EXISTS family_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS family_note text CHECK (family_note IS NULL OR length(family_note) <= 200),
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id);

ALTER TABLE public.clinic_sessions ALTER COLUMN room_id DROP NOT NULL;
ALTER TABLE public.clinic_sessions DROP CONSTRAINT IF EXISTS clinic_sessions_status_check;
ALTER TABLE public.clinic_sessions ADD CONSTRAINT clinic_sessions_status_check CHECK (status IN
  ('agendada','realizada','falta_justificada','falta_nao_justificada','cancelada_clinica','cancelada_terapeuta'));
ALTER TABLE public.clinic_sessions DROP CONSTRAINT IF EXISTS clinic_sessions_room_when_clinic;
ALTER TABLE public.clinic_sessions ADD CONSTRAINT clinic_sessions_room_when_clinic
  CHECK (location <> 'clinica' OR room_id IS NOT NULL);
-- Falta exige motivo nas linhas novas/alteradas.
ALTER TABLE public.clinic_sessions DROP CONSTRAINT IF EXISTS clinic_sessions_absence_reason_required;
ALTER TABLE public.clinic_sessions ADD CONSTRAINT clinic_sessions_absence_reason_required
  CHECK (status NOT IN ('falta_justificada','falta_nao_justificada') OR absence_reason_code IS NOT NULL) NOT VALID;
ALTER TABLE public.clinic_sessions DROP CONSTRAINT IF EXISTS clinic_sessions_actual_times;
ALTER TABLE public.clinic_sessions ADD CONSTRAINT clinic_sessions_actual_times
  CHECK (actual_end IS NULL OR actual_start IS NULL OR actual_end > actual_start);

CREATE INDEX IF NOT EXISTS clinic_sessions_clinic_date_idx ON public.clinic_sessions (clinic_id, session_date);
CREATE INDEX IF NOT EXISTS clinic_sessions_patient_date_idx ON public.clinic_sessions (patient_id, session_date);
CREATE INDEX IF NOT EXISTS clinic_sessions_therapist_date_idx ON public.clinic_sessions (therapist_user_id, session_date);
CREATE INDEX IF NOT EXISTS clinic_sessions_auth_idx ON public.clinic_sessions (insurance_authorization_id)
  WHERE insurance_authorization_id IS NOT NULL;
-- Sem dois atendimentos ativos do mesmo terapeuta no mesmo início.
CREATE UNIQUE INDEX IF NOT EXISTS clinic_sessions_therapist_slot_uq
  ON public.clinic_sessions (therapist_user_id, session_date, start_time)
  WHERE status NOT IN ('cancelada_clinica','cancelada_terapeuta');

ALTER TABLE public.clinic_replacements
  ADD COLUMN IF NOT EXISTS patient_id uuid REFERENCES public.patient_profiles(id) ON DELETE RESTRICT;

-- ── 4. Histórico de status (append-only) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.clinic_session_status_history (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clinic_id    uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  session_id   uuid NOT NULL REFERENCES public.clinic_sessions(id) ON DELETE CASCADE,
  from_status  text,
  to_status    text NOT NULL,
  absence_reason_code text,
  changed_by   uuid REFERENCES auth.users(id),
  changed_at   timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS csh_session_idx ON public.clinic_session_status_history (session_id, changed_at);

CREATE OR REPLACE FUNCTION public.clinic_sessions_track_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.status_changed_at := clock_timestamp();
    NEW.status_changed_by := coalesce(auth.uid(), NEW.status_changed_by);
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.clinic_sessions_log_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.clinic_session_status_history (clinic_id, session_id, from_status, to_status,
        absence_reason_code, changed_by)
    VALUES (NEW.clinic_id, NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
        NEW.absence_reason_code, NEW.status_changed_by);
  END IF;
  RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.append_only_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF; -- cascata
  RAISE EXCEPTION '% é somente inclusão', TG_TABLE_NAME USING ERRCODE = '42501';
END $$;
REVOKE ALL ON FUNCTION public.clinic_sessions_track_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clinic_sessions_log_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.append_only_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_clinic_sessions_track_status ON public.clinic_sessions;
CREATE TRIGGER trg_clinic_sessions_track_status BEFORE INSERT OR UPDATE OF status ON public.clinic_sessions
  FOR EACH ROW EXECUTE FUNCTION public.clinic_sessions_track_status();
DROP TRIGGER IF EXISTS trg_clinic_sessions_log_status ON public.clinic_sessions;
CREATE TRIGGER trg_clinic_sessions_log_status AFTER INSERT OR UPDATE OF status ON public.clinic_sessions
  FOR EACH ROW EXECUTE FUNCTION public.clinic_sessions_log_status();
DROP TRIGGER IF EXISTS trg_append_only ON public.clinic_session_status_history;
CREATE TRIGGER trg_append_only BEFORE UPDATE OR DELETE ON public.clinic_session_status_history
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();

-- Terapeuta/AT/supervisor só alteram presença/falta/horário real da própria
-- sessão; o resto da agenda é da coordenação e da recepção. service_role passa
-- (auth.uid() nulo) e a ServerFn faz a checagem de papel.
CREATE OR REPLACE FUNCTION public.clinic_sessions_guard_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_clinic_role(OLD.clinic_id, ARRAY['coordinator','receptionist']) THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status','absence_reason_code','absence_reason_text','absence_notified_at',
        'absence_notified_by','actual_start','actual_end','notes','updated_at','status_changed_by','status_changed_at'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['status','absence_reason_code','absence_reason_text','absence_notified_at',
        'absence_notified_by','actual_start','actual_end','notes','updated_at','status_changed_by','status_changed_at']) THEN
    RAISE EXCEPTION 'Profissional só altera presença e horário real da sessão' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.clinic_sessions_guard_update() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_clinic_sessions_guard_update ON public.clinic_sessions;
CREATE TRIGGER trg_clinic_sessions_guard_update BEFORE UPDATE ON public.clinic_sessions
  FOR EACH ROW EXECUTE FUNCTION public.clinic_sessions_guard_update();

-- ── 5. Mesma clínica nas referências novas ──────────────────────────────────
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('clinic_recurring_schedules', 'patient_id',                'patient_profiles'),
      ('clinic_sessions',            'patient_id',                'patient_profiles'),
      ('clinic_sessions',            'replacement_of_session_id', 'clinic_sessions'),
      ('clinic_sessions',            'attendance_policy_id',      'clinic_attendance_policies'),
      ('clinic_replacements',        'patient_id',                'patient_profiles')) AS t(tbl, col, ref)
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trg_same_clinic_' || r.col, r.tbl);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I, clinic_id ON public.%I '
                   'FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference(%L, %L)',
                   'trg_same_clinic_' || r.col, r.col, r.tbl, r.col, r.ref);
  END LOOP;
END $$;
DROP TRIGGER IF EXISTS trg_member_of_clinic ON public.clinic_sessions;
CREATE TRIGGER trg_member_of_clinic BEFORE INSERT OR UPDATE OF therapist_user_id, clinic_id ON public.clinic_sessions
  FOR EACH ROW EXECUTE FUNCTION public.assert_member_of_row_clinic('therapist_user_id');
DROP TRIGGER IF EXISTS trg_member_of_clinic ON public.clinic_recurring_schedules;
CREATE TRIGGER trg_member_of_clinic BEFORE INSERT OR UPDATE OF therapist_user_id, clinic_id ON public.clinic_recurring_schedules
  FOR EACH ROW EXECUTE FUNCTION public.assert_member_of_row_clinic('therapist_user_id');

-- ── 6. RLS por papel ────────────────────────────────────────────────────────
-- Leitura da agenda: coordenação, recepção, faturamento (clínica toda);
-- terapeuta/AT/supervisor: as próprias e as dos pacientes da sua equipe.
CREATE OR REPLACE FUNCTION public.can_read_agenda_row(p_clinic_id uuid, p_therapist uuid, p_patient uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.has_clinic_role(p_clinic_id, ARRAY['coordinator','receptionist','billing'])
      OR (public.has_clinic_role(p_clinic_id, ARRAY['therapist','at','supervisor'])
          AND (p_therapist = auth.uid() OR (p_patient IS NOT NULL AND public.is_patient_care_member(p_patient))))
$$;
REVOKE ALL ON FUNCTION public.can_read_agenda_row(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_agenda_row(uuid, uuid, uuid) TO authenticated, service_role;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clinic_sessions','clinic_recurring_schedules','clinic_replacements'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update_own', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated '
                   'USING (can_read_agenda_row(clinic_id, therapist_user_id, patient_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated '
                   'WITH CHECK (has_clinic_role(clinic_id, ARRAY[''coordinator'',''receptionist'']))', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated '
                   'USING (has_clinic_role(clinic_id, ARRAY[''coordinator'',''receptionist''])) '
                   'WITH CHECK (has_clinic_role(clinic_id, ARRAY[''coordinator'',''receptionist'']))', t || '_update', t);
  END LOOP;
END $$;
-- Profissional marca presença na própria sessão (colunas limitadas pelo gatilho acima).
CREATE POLICY clinic_sessions_update_own ON public.clinic_sessions
  FOR UPDATE TO authenticated
  USING (therapist_user_id = auth.uid() AND has_clinic_role(clinic_id, ARRAY['therapist','at','supervisor']))
  WITH CHECK (therapist_user_id = auth.uid());

ALTER TABLE public.clinic_attendance_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_session_status_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clinic_attendance_policies, public.clinic_session_status_history FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.clinic_attendance_policies TO authenticated;
GRANT SELECT ON public.clinic_session_status_history TO authenticated;
GRANT ALL ON public.clinic_attendance_policies, public.clinic_session_status_history TO service_role;
CREATE POLICY clinic_attendance_policies_select ON public.clinic_attendance_policies
  FOR SELECT TO authenticated USING (is_clinic_member(clinic_id));
CREATE POLICY clinic_attendance_policies_insert ON public.clinic_attendance_policies
  FOR INSERT TO authenticated WITH CHECK (is_clinic_coordinator(clinic_id));
CREATE POLICY csh_select ON public.clinic_session_status_history
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.clinic_sessions s WHERE s.id = session_id));  -- herda a RLS da sessão
