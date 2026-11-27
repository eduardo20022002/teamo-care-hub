-- ============================================================================
-- R3-51 · Fatia 1 · Paciente da clínica (separado da fila), responsáveis,
-- equipe do paciente e vínculo paciente-criança com consentimento/revogação.
--
-- Princípios (mesa/R2 Clínica §6.1, mesa/R2 Segurança §1-2, doc 45):
--  - paciente é da clínica (patient_profiles promovida); criança é da família;
--  - a clínica nunca cria children; vínculo só por convite preso ao e-mail
--    exato + aceite do dono da criança + consentimento no livro único
--    (consent_records, patch M7 07);
--  - revogar corta o acesso da família; o prontuário fica (Lei 13.787);
--  - exclusão lógica (archived_at) no lugar de ON DELETE CASCADE.
-- Só TEAmo - Dev até aprovação (produção = nível C).
-- ============================================================================

-- ── 1. patient_profiles: paciente existe sem a fila ─────────────────────────
ALTER TABLE public.patient_profiles ALTER COLUMN queue_entry_id DROP NOT NULL;
ALTER TABLE public.patient_profiles DROP CONSTRAINT IF EXISTS patient_profiles_queue_entry_id_fkey;
ALTER TABLE public.patient_profiles ADD CONSTRAINT patient_profiles_queue_entry_id_fkey
  FOREIGN KEY (queue_entry_id) REFERENCES public.queue_entries(id) ON DELETE SET NULL;
ALTER TABLE public.patient_profiles DROP CONSTRAINT IF EXISTS patient_profiles_clinic_id_fkey;
ALTER TABLE public.patient_profiles ADD CONSTRAINT patient_profiles_clinic_id_fkey
  FOREIGN KEY (clinic_id) REFERENCES public.clinics(id) ON DELETE RESTRICT;

ALTER TABLE public.patient_profiles
  ADD COLUMN IF NOT EXISTS payer_type     text CHECK (payer_type IS NULL OR payer_type IN ('particular','convenio','liminar','misto')),
  ADD COLUMN IF NOT EXISTS care_status    text NOT NULL DEFAULT 'ativo'
                                         CHECK (care_status IN ('em_avaliacao','ativo','pausado','alta')),
  ADD COLUMN IF NOT EXISTS diagnosis_text text CHECK (diagnosis_text IS NULL OR length(diagnosis_text) <= 500),
  ADD COLUMN IF NOT EXISTS cid            text CHECK (cid IS NULL OR cid ~ '^[A-Z0-9][A-Z0-9.]{1,9}$'),
  ADD COLUMN IF NOT EXISTS specialties    text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS source         text NOT NULL DEFAULT 'fila' CHECK (source IN ('fila','manual','importacao')),
  ADD COLUMN IF NOT EXISTS external_ref   text CHECK (external_ref IS NULL OR length(external_ref) <= 80),
  ADD COLUMN IF NOT EXISTS created_by     uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS archived_at    timestamptz;

-- Convênio/liminar exigem CID (mesa/R2 Clínica §7.1). NOT VALID: não reprova
-- linhas antigas, vale para novas e alteradas.
ALTER TABLE public.patient_profiles DROP CONSTRAINT IF EXISTS patient_profiles_cid_required;
ALTER TABLE public.patient_profiles ADD CONSTRAINT patient_profiles_cid_required
  CHECK (payer_type IS NULL OR payer_type IN ('particular') OR cid IS NOT NULL) NOT VALID;

CREATE INDEX IF NOT EXISTS patient_profiles_clinic_active_idx
  ON public.patient_profiles (clinic_id, care_status) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS patient_profiles_external_ref_uq
  ON public.patient_profiles (clinic_id, external_ref) WHERE external_ref IS NOT NULL;

-- ── 2. Responsáveis (substitui guardians jsonb nas linhas novas) ────────────
CREATE TABLE IF NOT EXISTS public.patient_guardians (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id             uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  patient_id            uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  full_name             text NOT NULL CHECK (length(full_name) BETWEEN 2 AND 160),
  relationship          text NOT NULL CHECK (length(relationship) BETWEEN 2 AND 40),
  phone                 text CHECK (phone IS NULL OR length(phone) <= 30),
  email                 text CHECK (email IS NULL OR length(email) <= 255),
  cpf                   text CHECK (cpf IS NULL OR cpf ~ '^[0-9]{11}$'),
  is_legal_guardian     boolean NOT NULL DEFAULT false,
  is_financial_guardian boolean NOT NULL DEFAULT false,
  user_id               uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by            uuid REFERENCES auth.users(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  archived_at           timestamptz
);
CREATE INDEX IF NOT EXISTS patient_guardians_patient_idx ON public.patient_guardians (patient_id) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS patient_guardians_clinic_idx ON public.patient_guardians (clinic_id);

-- ── 3. Equipe do paciente (quem atende/supervisiona quem) ───────────────────
-- Define o que terapeuta, AT e supervisor enxergam (doc 43 §8.1 item 3).
-- Supervisão ABA é REGISTRADA, não imposta (doc 51 §2, questionamento 9).
CREATE TABLE IF NOT EXISTS public.patient_care_team (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id      uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  patient_id     uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  member_user_id uuid NOT NULL REFERENCES auth.users(id),
  care_role      text NOT NULL CHECK (care_role IN ('terapeuta','at','supervisor')),
  specialty      text CHECK (specialty IS NULL OR specialty IN
                   ('aba','fono','to','psicologia','fisioterapia','psicomotricidade','musicoterapia','psicopedagogia','outra')),
  starts_on      date NOT NULL DEFAULT current_date,
  ends_on        date,
  created_by     uuid REFERENCES auth.users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE UNIQUE INDEX IF NOT EXISTS patient_care_team_active_uq
  ON public.patient_care_team (patient_id, member_user_id, care_role) WHERE ends_on IS NULL;
CREATE INDEX IF NOT EXISTS patient_care_team_member_idx ON public.patient_care_team (member_user_id, clinic_id);

-- O membro precisa pertencer à clínica do registro.
CREATE OR REPLACE FUNCTION public.assert_member_of_row_clinic()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_user uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
  IF v_user IS NULL THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clinic_members m
                  WHERE m.clinic_id = NEW.clinic_id AND m.user_id = v_user) THEN
    RAISE EXCEPTION 'Profissional não pertence à clínica: %.%', TG_TABLE_NAME, TG_ARGV[0]
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assert_member_of_row_clinic() FROM PUBLIC, anon, authenticated;

-- ── 4. Helpers de acesso ao paciente ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_patient_care_member(p_patient_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.patient_care_team t
    WHERE t.patient_id = p_patient_id AND t.member_user_id = auth.uid()
      AND t.starts_on <= current_date AND (t.ends_on IS NULL OR t.ends_on >= current_date)
      AND public.clinic_role(t.clinic_id) IN ('therapist','at','supervisor','coordinator'))
$$;

-- Identificação/agenda: coordenação, recepção, faturamento ou equipe do paciente.
CREATE OR REPLACE FUNCTION public.can_read_patient(p_patient_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.patient_profiles p
    WHERE p.id = p_patient_id
      AND (public.has_clinic_role(p.clinic_id, ARRAY['coordinator','receptionist','billing'])
           OR public.is_patient_care_member(p.id)))
$$;

-- Registro clínico: coordenação ou equipe do paciente (nunca recepção/faturamento).
CREATE OR REPLACE FUNCTION public.can_read_patient_clinical(p_patient_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.patient_profiles p
    WHERE p.id = p_patient_id
      AND (public.has_clinic_role(p.clinic_id, ARRAY['coordinator'])
           OR public.is_patient_care_member(p.id)))
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.is_patient_care_member(uuid)','public.can_read_patient(uuid)',
                           'public.can_read_patient_clinical(uuid)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

-- ── 5. Vínculo paciente-criança ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.patient_link_invites (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id        uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  patient_id       uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  guardian_id      uuid REFERENCES public.patient_guardians(id) ON DELETE SET NULL,
  email_normalized text NOT NULL CHECK (email_normalized = lower(btrim(email_normalized)) AND length(email_normalized) <= 255),
  token_sha256     text NOT NULL UNIQUE CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at       timestamptz NOT NULL,
  used_at          timestamptz,
  used_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at       timestamptz,
  created_by       uuid NOT NULL REFERENCES auth.users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at <= created_at + interval '7 days')
);
CREATE INDEX IF NOT EXISTS patient_link_invites_patient_idx ON public.patient_link_invites (patient_id);

CREATE TABLE IF NOT EXISTS public.patient_child_links (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id           uuid NOT NULL REFERENCES public.clinics(id) ON DELETE RESTRICT,
  patient_id          uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE RESTRICT,
  -- Família apagou a conta/criança: o vínculo cai junto (a trilha fica em audit_logs);
  -- paciente e prontuário da clínica ficam.
  child_id            uuid NOT NULL REFERENCES public.children(id) ON DELETE CASCADE,
  invite_id           uuid REFERENCES public.patient_link_invites(id) ON DELETE SET NULL,
  accepted_by_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_record_id   uuid REFERENCES public.consent_records(id) ON DELETE SET NULL,
  term_kind           text NOT NULL,
  term_version        text NOT NULL,
  status              text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','revogado')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  revoked_at          timestamptz,
  revoked_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_by_side     text CHECK (revoked_by_side IS NULL OR revoked_by_side IN ('familia','clinica')),
  revoke_reason       text CHECK (revoke_reason IS NULL OR length(revoke_reason) <= 300),
  CHECK ((status = 'ativo') = (revoked_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS patient_child_links_active_patient_uq
  ON public.patient_child_links (patient_id) WHERE status = 'ativo';
CREATE UNIQUE INDEX IF NOT EXISTS patient_child_links_active_child_uq
  ON public.patient_child_links (clinic_id, child_id) WHERE status = 'ativo';
CREATE INDEX IF NOT EXISTS patient_child_links_child_idx ON public.patient_child_links (child_id) WHERE status = 'ativo';

-- Finalidade e origem novas no livro de consentimento (precisa de parecer da
-- Segurança e do texto do termo "vinculo_clinica" aprovado por advogado).
ALTER TABLE public.consent_records DROP CONSTRAINT IF EXISTS consent_records_purpose_check;
ALTER TABLE public.consent_records ADD CONSTRAINT consent_records_purpose_check CHECK (purpose IN
  ('dados_saude_crianca','compartilhar_profissionais','compartilhar_link_externo','comunicacoes','vinculo_clinica'));
ALTER TABLE public.consent_records DROP CONSTRAINT IF EXISTS consent_records_source_check;
ALTER TABLE public.consent_records ADD CONSTRAINT consent_records_source_check CHECK (source IN
  ('cadastro_crianca','perfil','novo_aceite','vinculo_clinica'));

-- ── 6. Gatilhos de mesma clínica nas tabelas novas ──────────────────────────
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('patient_guardians',    'patient_id', 'patient_profiles'),
      ('patient_care_team',    'patient_id', 'patient_profiles'),
      ('patient_link_invites', 'patient_id', 'patient_profiles'),
      ('patient_child_links',  'patient_id', 'patient_profiles')) AS t(tbl, col, ref)
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trg_same_clinic_' || r.col, r.tbl);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I, clinic_id ON public.%I '
                   'FOR EACH ROW EXECUTE FUNCTION public.assert_same_clinic_reference(%L, %L)',
                   'trg_same_clinic_' || r.col, r.col, r.tbl, r.col, r.ref);
  END LOOP;
END $$;
DROP TRIGGER IF EXISTS trg_member_of_clinic ON public.patient_care_team;
CREATE TRIGGER trg_member_of_clinic BEFORE INSERT OR UPDATE OF member_user_id, clinic_id ON public.patient_care_team
  FOR EACH ROW EXECUTE FUNCTION public.assert_member_of_row_clinic('member_user_id');

-- ── 7. RLS ──────────────────────────────────────────────────────────────────
ALTER TABLE public.patient_guardians    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_care_team    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_link_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_child_links  ENABLE ROW LEVEL SECURITY;

-- Supabase concede ALL por padrão a anon/authenticated em tabela nova: zera e
-- concede só o necessário (inclusive por coluna).
REVOKE ALL ON public.patient_guardians, public.patient_care_team,
              public.patient_link_invites, public.patient_child_links FROM PUBLIC, anon, authenticated;

-- patient_profiles: substitui o "coordinator ALL" por policies por papel.
DROP POLICY IF EXISTS patient_profiles_coordinator_all ON public.patient_profiles;
DROP POLICY IF EXISTS patient_profiles_select_by_role ON public.patient_profiles;
DROP POLICY IF EXISTS patient_profiles_insert_staff ON public.patient_profiles;
DROP POLICY IF EXISTS patient_profiles_update_staff ON public.patient_profiles;
CREATE POLICY patient_profiles_select_by_role ON public.patient_profiles
  FOR SELECT TO authenticated USING (can_read_patient(id));
CREATE POLICY patient_profiles_insert_staff ON public.patient_profiles
  FOR INSERT TO authenticated WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist']));
CREATE POLICY patient_profiles_update_staff ON public.patient_profiles
  FOR UPDATE TO authenticated USING (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist']))
  WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist']));
-- sem DELETE: exclusão lógica (archived_at)

-- patient_guardians: CPF fora do alcance do cliente (só ServerFn com service_role).
CREATE POLICY patient_guardians_select ON public.patient_guardians
  FOR SELECT TO authenticated USING (can_read_patient(patient_id));
CREATE POLICY patient_guardians_insert ON public.patient_guardians
  FOR INSERT TO authenticated WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist']));
CREATE POLICY patient_guardians_update ON public.patient_guardians
  FOR UPDATE TO authenticated USING (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist']))
  WITH CHECK (has_clinic_role(clinic_id, ARRAY['coordinator','receptionist']));
GRANT SELECT (id, clinic_id, patient_id, full_name, relationship, phone, email, is_legal_guardian,
              is_financial_guardian, user_id, created_at, archived_at) ON public.patient_guardians TO authenticated;
GRANT INSERT (clinic_id, patient_id, full_name, relationship, phone, email, is_legal_guardian,
              is_financial_guardian, created_by) ON public.patient_guardians TO authenticated;
GRANT UPDATE (full_name, relationship, phone, email, is_legal_guardian, is_financial_guardian, archived_at)
  ON public.patient_guardians TO authenticated;
GRANT ALL ON public.patient_guardians TO service_role;

-- patient_care_team: coordenação monta a equipe; todos os membros ativos leem.
CREATE POLICY patient_care_team_select ON public.patient_care_team
  FOR SELECT TO authenticated USING (is_clinic_member(clinic_id));
CREATE POLICY patient_care_team_write ON public.patient_care_team
  FOR ALL TO authenticated USING (is_clinic_coordinator(clinic_id)) WITH CHECK (is_clinic_coordinator(clinic_id));
GRANT SELECT, INSERT, UPDATE ON public.patient_care_team TO authenticated;
GRANT ALL ON public.patient_care_team TO service_role;

-- patient_link_invites: só servidor (token_hash nunca vai ao cliente).
CREATE POLICY patient_link_invites_server_only ON public.patient_link_invites
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON public.patient_link_invites FROM authenticated;
GRANT ALL ON public.patient_link_invites TO service_role;

-- patient_child_links: leitura pela clínica (quem lê o paciente) e pelo dono
-- da criança. Escrita só pelas RPCs abaixo (service_role).
CREATE POLICY patient_child_links_select_clinic ON public.patient_child_links
  FOR SELECT TO authenticated USING (can_read_patient(patient_id));
CREATE POLICY patient_child_links_select_family ON public.patient_child_links
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.children c WHERE c.id = child_id AND c.user_id = auth.uid()));
GRANT SELECT ON public.patient_child_links TO authenticated;
GRANT ALL ON public.patient_child_links TO service_role;

-- ── 8. RPCs de servidor (service_role) ──────────────────────────────────────
-- Aceite: convite válido + e-mail exato + dono da criança + consentimento.
CREATE OR REPLACE FUNCTION public.accept_patient_link_invite(
  p_token_sha256 text, p_user_id uuid, p_user_email text, p_child_id uuid,
  p_term_kind text, p_term_version text, p_term_sha256 text,
  p_ip_hash text, p_user_agent text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_inv     public.patient_link_invites%ROWTYPE;
  v_owner   uuid;
  v_consent uuid;
  v_link    uuid;
BEGIN
  SELECT * INTO v_inv FROM public.patient_link_invites
   WHERE token_sha256 = p_token_sha256 FOR UPDATE;
  IF NOT FOUND OR v_inv.used_at IS NOT NULL OR v_inv.revoked_at IS NOT NULL OR v_inv.expires_at <= now() THEN
    RAISE EXCEPTION 'LINK_INVITE_INVALID' USING ERRCODE = '22023';
  END IF;
  IF lower(btrim(coalesce(p_user_email, ''))) <> v_inv.email_normalized THEN
    RAISE EXCEPTION 'LINK_INVITE_OTHER_EMAIL' USING ERRCODE = '42501';
  END IF;
  SELECT user_id INTO v_owner FROM public.children WHERE id = p_child_id;
  IF v_owner IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'LINK_NOT_CHILD_OWNER' USING ERRCODE = '42501';
  END IF;

  PERFORM public._insert_parental_consent(
    p_user_id, p_child_id, p_term_kind, p_term_version, p_term_sha256,
    jsonb_build_array(jsonb_build_object('purpose','vinculo_clinica','granted',true,
                                         'legal_basis','lgpd_art11_I_art14_par1')),
    true, 'convite_email_exato', p_ip_hash, p_user_agent, 'vinculo_clinica');
  SELECT id INTO v_consent FROM public.consent_records
   WHERE user_id = p_user_id AND child_id = p_child_id AND purpose = 'vinculo_clinica'
   ORDER BY seq DESC LIMIT 1;

  INSERT INTO public.patient_child_links (clinic_id, patient_id, child_id, invite_id,
      accepted_by_user_id, consent_record_id, term_kind, term_version)
  VALUES (v_inv.clinic_id, v_inv.patient_id, p_child_id, v_inv.id,
      p_user_id, v_consent, p_term_kind, p_term_version)
  RETURNING id INTO v_link;

  UPDATE public.patient_link_invites SET used_at = now(), used_by = p_user_id WHERE id = v_inv.id;
  UPDATE public.patient_guardians SET user_id = p_user_id
   WHERE id = v_inv.guardian_id AND user_id IS NULL;
  RETURN v_link;
END $$;

-- Revogação: pela família (dono da criança; grava revogação no livro) ou pela
-- coordenação (alta/encerramento). Efeito imediato: a RLS e as ServerFns da
-- família só leem vínculo 'ativo'.
CREATE OR REPLACE FUNCTION public.revoke_patient_link(
  p_link_id uuid, p_actor_user_id uuid, p_reason text,
  p_term_sha256 text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_link  public.patient_child_links%ROWTYPE;
  v_owner uuid;
  v_side  text;
BEGIN
  SELECT * INTO v_link FROM public.patient_child_links WHERE id = p_link_id FOR UPDATE;
  IF NOT FOUND OR v_link.status <> 'ativo' THEN
    RAISE EXCEPTION 'LINK_NOT_ACTIVE' USING ERRCODE = '22023';
  END IF;
  SELECT user_id INTO v_owner FROM public.children WHERE id = v_link.child_id;
  IF v_owner = p_actor_user_id THEN
    v_side := 'familia';
  ELSIF EXISTS (SELECT 1 FROM public.clinic_members m
                 WHERE m.clinic_id = v_link.clinic_id AND m.user_id = p_actor_user_id
                   AND m.role = 'coordinator' AND m.joined_at IS NOT NULL AND m.archived_at IS NULL) THEN
    v_side := 'clinica';
  ELSE
    RAISE EXCEPTION 'LINK_REVOKE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  UPDATE public.patient_child_links
     SET status = 'revogado', revoked_at = now(), revoked_by = p_actor_user_id,
         revoked_by_side = v_side, revoke_reason = left(p_reason, 300)
   WHERE id = p_link_id;

  IF v_side = 'familia' THEN
    INSERT INTO public.consent_records (user_id, child_id, term_kind, term_version, term_sha256,
        purpose, granted, legal_basis, guardian_declaration, verification_method, source)
    SELECT p_actor_user_id, v_link.child_id, v_link.term_kind, v_link.term_version,
           coalesce(p_term_sha256, cr.term_sha256), 'vinculo_clinica', false,
           'lgpd_art11_I_art14_par1', true, 'revogacao_no_app', 'vinculo_clinica'
      FROM public.consent_records cr WHERE cr.id = v_link.consent_record_id;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.accept_patient_link_invite(text, uuid, text, uuid, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_patient_link_invite(text, uuid, text, uuid, text, text, text, text, text)
  TO service_role;
REVOKE ALL ON FUNCTION public.revoke_patient_link(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_patient_link(uuid, uuid, text, text) TO service_role;
