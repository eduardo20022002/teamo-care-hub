-- ============================================================================
-- security(lgpd): consentimento do vínculo família-clínica + prova guardada
-- após a exclusão da conta + livro de consentimento sem IP
-- Missão S4 (27/11/2026) · Segurança e LGPD TEAmo · decisão A17 do Atlas
--
-- Depende de: 20261127020000 (M7-07, livro consent_records) e
--             20261127100100 (R3-51, patient_child_links e convites).
--
-- 1. M7-07, crítica RC2:
--    a) o livro deixa de guardar IP (coluna ip_hash removida; funções sem o
--       parâmetro). A prova é: conta, data do servidor, versão e hash do
--       texto, finalidade, declaração de responsável e método de verificação.
--    b) a exclusão da conta ou da criança não apaga mais a prova. O registro
--       fica guardado por 5 anos a partir da exclusão (consent_evidence_holds),
--       sem acesso do cliente, e é apagado depois pela função de expurgo.
--       Base legal da guarda: LGPD art. 16, I (ônus da prova do art. 8º, §2º)
--       e art. 7º, VI / 11, II, "d" (exercício regular de direitos). Prazo de
--       5 anos: prescrição do CDC, art. 27. [A validar com advogado.]
-- 2. Vínculo (A17): finalidade própria ('vinculo_clinica' e a opcional
--    'vinculo_clinica_plano'), termo próprio, registro identifica a clínica
--    (clinic_id + nome no momento do aceite) e o vínculo; um vínculo por
--    responsável legal cadastrado (os dois pais podem ter o seu); revogação
--    pela família grava evento no livro.
-- Só TEAmo - Dev até aprovação (produção = nível C).
-- ============================================================================

-- ── 1a. Sem IP no livro ─────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.accept_patient_link_invite(text, uuid, text, uuid, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.create_child_with_parental_consent(uuid, text, date, jsonb, text, text, text, text, jsonb, boolean, text, text, text, text);
DROP FUNCTION IF EXISTS public.record_parental_consent(uuid, uuid, text, text, text, jsonb, boolean, text, text, text, text);
DROP FUNCTION IF EXISTS public._insert_parental_consent(uuid, uuid, text, text, text, jsonb, boolean, text, text, text, text);

-- A view depende das colunas: recria no fim.
DROP VIEW IF EXISTS public.current_parental_consents;
ALTER TABLE public.consent_records DROP COLUMN IF EXISTS ip_hash;

-- ── 1b. Prova sobrevive à exclusão (sem cascata) ────────────────────────────
ALTER TABLE public.consent_records DROP CONSTRAINT IF EXISTS consent_records_user_id_fkey;
ALTER TABLE public.consent_records DROP CONSTRAINT IF EXISTS consent_records_child_id_fkey;

CREATE TABLE IF NOT EXISTS public.consent_evidence_holds (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_user_id       uuid        NOT NULL,
  child_id              uuid,
  -- Só para responder a pedido do titular ou da ANPD sobre uma conta já
  -- excluída. Nunca o e-mail em claro.
  subject_email_sha256  text        CHECK (subject_email_sha256 IS NULL OR subject_email_sha256 ~ '^[0-9a-f]{64}$'),
  erased_at             timestamptz NOT NULL DEFAULT now(),
  retain_until          timestamptz NOT NULL,
  legal_basis           text        NOT NULL DEFAULT 'lgpd_art16_I_art8_par2_art7_VI',
  CHECK (retain_until > erased_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS consent_evidence_holds_subject_uq
  ON public.consent_evidence_holds (subject_user_id, child_id) NULLS NOT DISTINCT;
ALTER TABLE public.consent_evidence_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.consent_evidence_holds FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.consent_evidence_holds TO service_role;
-- Sem policy para anon/authenticated: ninguém do cliente lê.
COMMENT ON TABLE public.consent_evidence_holds IS
  'LGPD art. 16 I e 8 §2: guarda da prova de consentimento por 5 anos após a exclusão da conta ou da criança. Expurgo: purge_expired_consent_evidence().';

CREATE OR REPLACE FUNCTION public.consent_evidence_hold_on_user_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.consent_records r WHERE r.user_id = OLD.id) THEN
    INSERT INTO public.consent_evidence_holds (subject_user_id, child_id, subject_email_sha256, retain_until)
    VALUES (OLD.id, NULL,
            CASE WHEN OLD.email IS NULL THEN NULL
                 ELSE encode(sha256(convert_to(lower(btrim(OLD.email)), 'UTF8')), 'hex') END,
            now() + interval '5 years')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.consent_evidence_hold_on_user_delete() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS trg_consent_evidence_hold ON auth.users;
CREATE TRIGGER trg_consent_evidence_hold AFTER DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.consent_evidence_hold_on_user_delete();

CREATE OR REPLACE FUNCTION public.consent_evidence_hold_on_child_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.consent_records r WHERE r.child_id = OLD.id) THEN
    INSERT INTO public.consent_evidence_holds (subject_user_id, child_id, retain_until)
    VALUES (OLD.user_id, OLD.id, now() + interval '5 years')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.consent_evidence_hold_on_child_delete() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS trg_consent_evidence_hold ON public.children;
CREATE TRIGGER trg_consent_evidence_hold AFTER DELETE ON public.children
  FOR EACH ROW EXECUTE FUNCTION public.consent_evidence_hold_on_child_delete();

-- Append-only: nenhuma alteração; DELETE só pelo expurgo após o prazo.
CREATE OR REPLACE FUNCTION public.consent_records_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('teamo.consent_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'consent_records é append-only (%).', TG_OP USING ERRCODE = '42501';
END $$;
REVOKE EXECUTE ON FUNCTION public.consent_records_append_only() FROM PUBLIC, anon, authenticated;

-- Expurgo: apaga só a prova cujo prazo venceu. Agendar (pg_cron) é nível C.
CREATE OR REPLACE FUNCTION public.purge_expired_consent_evidence()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_count integer;
BEGIN
  PERFORM set_config('teamo.consent_purge', 'on', true);
  WITH expired AS (
    SELECT subject_user_id, child_id FROM public.consent_evidence_holds WHERE retain_until <= now()
  ), del AS (
    DELETE FROM public.consent_records r
     USING expired e
     WHERE (e.child_id IS NULL AND r.user_id = e.subject_user_id
            AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = e.subject_user_id))
        OR (e.child_id IS NOT NULL AND r.child_id = e.child_id
            AND NOT EXISTS (SELECT 1 FROM public.children c WHERE c.id = e.child_id))
    RETURNING r.id
  )
  SELECT count(*) INTO v_count FROM del;
  PERFORM set_config('teamo.consent_purge', '', true);
  DELETE FROM public.consent_evidence_holds WHERE retain_until <= now();
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.purge_expired_consent_evidence() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_consent_evidence() TO service_role;

-- ── 2. Vínculo: colunas, finalidades e termo ────────────────────────────────
ALTER TABLE public.consent_records
  ADD COLUMN IF NOT EXISTS clinic_id            uuid,
  ADD COLUMN IF NOT EXISTS clinic_name_snapshot text CHECK (clinic_name_snapshot IS NULL OR length(clinic_name_snapshot) <= 160),
  ADD COLUMN IF NOT EXISTS patient_id           uuid,
  ADD COLUMN IF NOT EXISTS patient_link_id      uuid,
  ADD COLUMN IF NOT EXISTS guardian_id          uuid;
-- Sem FK de propósito: a prova não pode sumir em cascata.

ALTER TABLE public.consent_records DROP CONSTRAINT IF EXISTS consent_records_purpose_check;
ALTER TABLE public.consent_records ADD CONSTRAINT consent_records_purpose_check CHECK (purpose IN
  ('dados_saude_crianca','compartilhar_profissionais','compartilhar_link_externo','comunicacoes',
   'vinculo_clinica','vinculo_clinica_plano'));
ALTER TABLE public.consent_records DROP CONSTRAINT IF EXISTS consent_records_source_check;
ALTER TABLE public.consent_records ADD CONSTRAINT consent_records_source_check CHECK (source IN
  ('cadastro_crianca','perfil','novo_aceite','vinculo_clinica','vinculo_clinica_perfil'));
-- Toda finalidade de vínculo identifica a clínica e o vínculo. NOT VALID: o
-- livro é append-only e o Dev pode ter linhas de teste antigas.
ALTER TABLE public.consent_records DROP CONSTRAINT IF EXISTS consent_records_clinic_identified;
ALTER TABLE public.consent_records ADD CONSTRAINT consent_records_clinic_identified CHECK (
  (purpose IN ('vinculo_clinica','vinculo_clinica_plano'))
  = (clinic_id IS NOT NULL AND clinic_name_snapshot IS NOT NULL AND patient_link_id IS NOT NULL)) NOT VALID;
CREATE INDEX IF NOT EXISTS consent_records_link_idx
  ON public.consent_records (patient_link_id, purpose, seq DESC) WHERE patient_link_id IS NOT NULL;

-- Hash de src/lib/clinic-link-consent-terms.ts (CLINIC_LINK_CONSENT_FULL_TEXT).
INSERT INTO public.consent_terms (kind, version, text_sha256)
VALUES ('vinculo_clinica', '2026-11-27.v1', 'b8d3c5df20a91c4fa9902a1089886554aa766648b6524f64112dd1fddc39a769')
ON CONFLICT (kind, version) DO NOTHING;

-- Um vínculo ativo por (paciente, responsável), não por paciente: os dois
-- responsáveis legais podem acompanhar (CC arts. 1.634 e 1.584 §6º).
DROP INDEX IF EXISTS public.patient_child_links_active_patient_uq;
CREATE UNIQUE INDEX IF NOT EXISTS patient_child_links_active_patient_guardian_uq
  ON public.patient_child_links (patient_id, accepted_by_user_id) WHERE status = 'ativo';
ALTER TABLE public.patient_child_links ADD COLUMN IF NOT EXISTS guardian_id uuid
  REFERENCES public.patient_guardians(id) ON DELETE SET NULL;

-- ── 3. Visões de estado atual ───────────────────────────────────────────────
CREATE OR REPLACE VIEW public.current_parental_consents
WITH (security_invoker = true) AS
SELECT DISTINCT ON (user_id, child_id, purpose)
  user_id, child_id, purpose, granted, term_version, legal_basis, created_at
FROM public.consent_records
WHERE clinic_id IS NULL
ORDER BY user_id, child_id, purpose, seq DESC;
REVOKE ALL ON public.current_parental_consents FROM PUBLIC, anon;
GRANT SELECT ON public.current_parental_consents TO authenticated, service_role;

CREATE OR REPLACE VIEW public.current_clinic_link_consents
WITH (security_invoker = true) AS
SELECT DISTINCT ON (patient_link_id, purpose)
  user_id, child_id, clinic_id, clinic_name_snapshot, patient_link_id, purpose, granted,
  term_version, legal_basis, created_at
FROM public.consent_records
WHERE patient_link_id IS NOT NULL
ORDER BY patient_link_id, purpose, seq DESC;
REVOKE ALL ON public.current_clinic_link_consents FROM PUBLIC, anon;
GRANT SELECT ON public.current_clinic_link_consents TO authenticated, service_role;

-- ── 4. Consentimento parental (M7-07) sem IP ────────────────────────────────
CREATE OR REPLACE FUNCTION public._insert_parental_consent(
  p_user_id uuid, p_child_id uuid, p_term_kind text, p_term_version text, p_term_sha256 text,
  p_purposes jsonb, p_guardian_declaration boolean, p_verification_method text,
  p_user_agent text, p_source text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r jsonb;
BEGIN
  IF p_term_kind <> 'consentimento_parental' OR NOT EXISTS (SELECT 1 FROM public.consent_terms t
                  WHERE t.kind = p_term_kind AND t.version = p_term_version
                    AND t.text_sha256 = p_term_sha256 AND t.retired_at IS NULL) THEN
    RAISE EXCEPTION 'CONSENT_TERM_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_guardian_declaration IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'CONSENT_GUARDIAN_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_purposes) <> 'array' OR jsonb_array_length(p_purposes) = 0 THEN
    RAISE EXCEPTION 'CONSENT_PURPOSES_REQUIRED' USING ERRCODE = '22023';
  END IF;
  FOR r IN SELECT * FROM jsonb_array_elements(p_purposes) LOOP
    IF r->>'purpose' IN ('vinculo_clinica','vinculo_clinica_plano') THEN
      RAISE EXCEPTION 'CONSENT_PURPOSE_INVALID' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.consent_records (
      user_id, child_id, term_kind, term_version, term_sha256, purpose, granted, legal_basis,
      guardian_declaration, verification_method, user_agent, source)
    VALUES (
      p_user_id, p_child_id, p_term_kind, p_term_version, p_term_sha256,
      r->>'purpose', (r->>'granted')::boolean, r->>'legal_basis',
      true, left(p_verification_method, 80), left(p_user_agent, 300), p_source);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public._insert_parental_consent(uuid, uuid, text, text, text, jsonb, boolean, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_child_with_parental_consent(
  p_user_id uuid, p_name text, p_birth_date date, p_diagnoses jsonb, p_relation text,
  p_term_kind text, p_term_version text, p_term_sha256 text, p_purposes jsonb,
  p_guardian_declaration boolean, p_verification_method text,
  p_user_agent text, p_source text
) RETURNS public.children LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_child public.children;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_purposes) e
                  WHERE e->>'purpose' = 'dados_saude_crianca' AND (e->>'granted')::boolean) THEN
    RAISE EXCEPTION 'CONSENT_STORAGE_REQUIRED' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('teamo.consent_insert', 'on', true);
  INSERT INTO public.children (user_id, name, birth_date, diagnoses, relation, created_by_type)
  VALUES (p_user_id, p_name, p_birth_date, coalesce(p_diagnoses, '[]'::jsonb), p_relation, 'parent')
  RETURNING * INTO v_child;
  PERFORM set_config('teamo.consent_insert', '', true);
  PERFORM public._insert_parental_consent(p_user_id, v_child.id, p_term_kind, p_term_version, p_term_sha256,
    p_purposes, p_guardian_declaration, p_verification_method, p_user_agent, p_source);
  RETURN v_child;
END $$;
REVOKE EXECUTE ON FUNCTION public.create_child_with_parental_consent(uuid, text, date, jsonb, text, text, text, text, jsonb, boolean, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_child_with_parental_consent(uuid, text, date, jsonb, text, text, text, text, jsonb, boolean, text, text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.record_parental_consent(
  p_user_id uuid, p_child_id uuid, p_term_kind text, p_term_version text, p_term_sha256 text,
  p_purposes jsonb, p_guardian_declaration boolean, p_verification_method text,
  p_user_agent text, p_source text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.children c WHERE c.id = p_child_id AND c.user_id = p_user_id) THEN
    RAISE EXCEPTION 'CONSENT_CHILD_NOT_OWNED' USING ERRCODE = '42501';
  END IF;
  PERFORM public._insert_parental_consent(p_user_id, p_child_id, p_term_kind, p_term_version, p_term_sha256,
    p_purposes, p_guardian_declaration, p_verification_method, p_user_agent, p_source);
END $$;
REVOKE EXECUTE ON FUNCTION public.record_parental_consent(uuid, uuid, text, text, text, jsonb, boolean, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_parental_consent(uuid, uuid, text, text, text, jsonb, boolean, text, text, text)
  TO service_role;

-- ── 5. Vínculo: gravação interna, aceite, mudança e revogação ───────────────
CREATE OR REPLACE FUNCTION public._insert_clinic_link_consent(
  p_link public.patient_child_links, p_user_id uuid, p_term_version text, p_term_sha256 text,
  p_purpose text, p_granted boolean, p_verification_method text, p_user_agent text, p_source text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_clinic_name text;
BEGIN
  SELECT name INTO v_clinic_name FROM public.clinics WHERE id = p_link.clinic_id;
  INSERT INTO public.consent_records (
    user_id, child_id, term_kind, term_version, term_sha256, purpose, granted, legal_basis,
    guardian_declaration, verification_method, user_agent, source,
    clinic_id, clinic_name_snapshot, patient_id, patient_link_id, guardian_id)
  VALUES (
    p_user_id, p_link.child_id, 'vinculo_clinica', p_term_version, p_term_sha256, p_purpose, p_granted,
    'lgpd_art11_I_art14_par1', true, left(p_verification_method, 80), left(p_user_agent, 300), p_source,
    p_link.clinic_id, left(coalesce(v_clinic_name, '(clínica sem nome)'), 160), p_link.patient_id, p_link.id,
    p_link.guardian_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public._insert_clinic_link_consent(public.patient_child_links, uuid, text, text, text, boolean, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- Aceite: convite válido + e-mail exato + responsável legal cadastrado pela
-- clínica + dono da criança + termo do vínculo + finalidade obrigatória.
-- p_purposes: [{"purpose":"vinculo_clinica","granted":true}, ...]; só as
-- finalidades marcadas são gravadas (nenhuma opcional "false" no aceite).
CREATE OR REPLACE FUNCTION public.accept_patient_link_invite(
  p_token_sha256 text, p_user_id uuid, p_user_email text, p_child_id uuid,
  p_term_version text, p_term_sha256 text, p_purposes jsonb,
  p_guardian_declaration boolean, p_verification_method text, p_user_agent text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_inv      public.patient_link_invites%ROWTYPE;
  v_guardian public.patient_guardians%ROWTYPE;
  v_link     public.patient_child_links%ROWTYPE;
  v_consent  uuid;
  r          jsonb;
BEGIN
  SELECT * INTO v_inv FROM public.patient_link_invites WHERE token_sha256 = p_token_sha256 FOR UPDATE;
  IF NOT FOUND OR v_inv.used_at IS NOT NULL OR v_inv.revoked_at IS NOT NULL OR v_inv.expires_at <= now() THEN
    RAISE EXCEPTION 'LINK_INVITE_INVALID' USING ERRCODE = '22023';
  END IF;
  IF lower(btrim(coalesce(p_user_email, ''))) <> v_inv.email_normalized THEN
    RAISE EXCEPTION 'LINK_INVITE_OTHER_EMAIL' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_guardian FROM public.patient_guardians WHERE id = v_inv.guardian_id;
  IF NOT FOUND OR v_guardian.archived_at IS NOT NULL OR NOT v_guardian.is_legal_guardian
     OR v_guardian.patient_id <> v_inv.patient_id
     OR lower(btrim(coalesce(v_guardian.email, ''))) <> v_inv.email_normalized THEN
    RAISE EXCEPTION 'LINK_GUARDIAN_NOT_LEGAL' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.children WHERE id = p_child_id AND user_id = p_user_id) THEN
    RAISE EXCEPTION 'LINK_NOT_CHILD_OWNER' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.consent_terms t
                  WHERE t.kind = 'vinculo_clinica' AND t.version = p_term_version
                    AND t.text_sha256 = p_term_sha256 AND t.retired_at IS NULL) THEN
    RAISE EXCEPTION 'CONSENT_TERM_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_guardian_declaration IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'CONSENT_GUARDIAN_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_purposes) <> 'array'
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_purposes) e
                 WHERE e->>'purpose' NOT IN ('vinculo_clinica','vinculo_clinica_plano')
                    OR jsonb_typeof(e->'granted') <> 'boolean')
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_purposes) e
                     WHERE e->>'purpose' = 'vinculo_clinica' AND (e->>'granted')::boolean) THEN
    RAISE EXCEPTION 'CONSENT_PURPOSES_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.patient_child_links
              WHERE status = 'ativo' AND clinic_id = v_inv.clinic_id AND child_id = p_child_id) THEN
    RAISE EXCEPTION 'LINK_CHILD_ALREADY_LINKED' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.patient_child_links (clinic_id, patient_id, child_id, invite_id, guardian_id,
      accepted_by_user_id, term_kind, term_version)
  VALUES (v_inv.clinic_id, v_inv.patient_id, p_child_id, v_inv.id, v_guardian.id,
      p_user_id, 'vinculo_clinica', p_term_version)
  RETURNING * INTO v_link;

  FOR r IN SELECT DISTINCT ON (e->>'purpose') e FROM jsonb_array_elements(p_purposes) e
            WHERE (e->>'granted')::boolean ORDER BY e->>'purpose' LOOP
    v_consent := public._insert_clinic_link_consent(v_link, p_user_id, p_term_version, p_term_sha256,
      r->>'purpose', true, p_verification_method, p_user_agent, 'vinculo_clinica');
  END LOOP;
  UPDATE public.patient_child_links SET consent_record_id = (
      SELECT id FROM public.consent_records WHERE patient_link_id = v_link.id AND purpose = 'vinculo_clinica'
       ORDER BY seq DESC LIMIT 1)
   WHERE id = v_link.id;

  UPDATE public.patient_link_invites SET used_at = now(), used_by = p_user_id WHERE id = v_inv.id;
  UPDATE public.patient_guardians SET user_id = p_user_id WHERE id = v_guardian.id AND user_id IS NULL;
  RETURN v_link.id;
END $$;
REVOKE ALL ON FUNCTION public.accept_patient_link_invite(text, uuid, text, uuid, text, text, jsonb, boolean, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_patient_link_invite(text, uuid, text, uuid, text, text, jsonb, boolean, text, text)
  TO service_role;

-- Mudar finalidade opcional com o vínculo ativo (só quem aceitou).
-- Desfazer o vínculo inteiro é revoke_patient_link.
CREATE OR REPLACE FUNCTION public.record_clinic_link_consent(
  p_link_id uuid, p_user_id uuid, p_term_version text, p_term_sha256 text,
  p_purpose text, p_granted boolean, p_verification_method text, p_user_agent text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_link public.patient_child_links%ROWTYPE;
BEGIN
  SELECT * INTO v_link FROM public.patient_child_links WHERE id = p_link_id FOR UPDATE;
  IF NOT FOUND OR v_link.status <> 'ativo' OR v_link.accepted_by_user_id IS DISTINCT FROM p_user_id
     OR NOT EXISTS (SELECT 1 FROM public.children c WHERE c.id = v_link.child_id AND c.user_id = p_user_id) THEN
    RAISE EXCEPTION 'LINK_NOT_FOUND' USING ERRCODE = '42501';
  END IF;
  IF p_purpose IS DISTINCT FROM 'vinculo_clinica_plano' OR p_granted IS NULL THEN
    RAISE EXCEPTION 'CONSENT_PURPOSE_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.consent_terms t
                  WHERE t.kind = 'vinculo_clinica' AND t.version = p_term_version
                    AND t.text_sha256 = p_term_sha256 AND t.retired_at IS NULL) THEN
    RAISE EXCEPTION 'CONSENT_TERM_INVALID' USING ERRCODE = '22023';
  END IF;
  PERFORM public._insert_clinic_link_consent(v_link, p_user_id, p_term_version, p_term_sha256,
    p_purpose, p_granted, p_verification_method, p_user_agent, 'vinculo_clinica_perfil');
END $$;
REVOKE ALL ON FUNCTION public.record_clinic_link_consent(uuid, uuid, text, text, text, boolean, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_clinic_link_consent(uuid, uuid, text, text, text, boolean, text, text)
  TO service_role;

-- Revogação. Família: só quem aceitou aquele vínculo (um responsável não
-- desfaz o do outro); grava revogação de cada finalidade ativa. Clínica:
-- coordenação encerra o vínculo (auditoria na ServerFn; o consentimento da
-- família não muda, e um novo vínculo exige novo convite e novo aceite).
CREATE OR REPLACE FUNCTION public.revoke_patient_link(
  p_link_id uuid, p_actor_user_id uuid, p_reason text, p_term_sha256 text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_link public.patient_child_links%ROWTYPE;
  v_side text;
  c      record;
BEGIN
  SELECT * INTO v_link FROM public.patient_child_links WHERE id = p_link_id FOR UPDATE;
  IF NOT FOUND OR v_link.status <> 'ativo' THEN
    RAISE EXCEPTION 'LINK_NOT_ACTIVE' USING ERRCODE = '22023';
  END IF;
  IF v_link.accepted_by_user_id = p_actor_user_id
     AND EXISTS (SELECT 1 FROM public.children ch WHERE ch.id = v_link.child_id AND ch.user_id = p_actor_user_id) THEN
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
    FOR c IN SELECT * FROM public.current_clinic_link_consents
              WHERE patient_link_id = p_link_id AND granted LOOP
      PERFORM public._insert_clinic_link_consent(v_link, p_actor_user_id, c.term_version,
        (SELECT r.term_sha256 FROM public.consent_records r
          WHERE r.patient_link_id = p_link_id AND r.purpose = c.purpose ORDER BY r.seq DESC LIMIT 1),
        c.purpose, false, 'revogacao_no_app', NULL, 'vinculo_clinica_perfil');
    END LOOP;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.revoke_patient_link(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_patient_link(uuid, uuid, text, text) TO service_role;

-- Para RLS e ServerFns da parte C: o vínculo está ativo E a finalidade está
-- consentida agora? Só responde para quem é parte (família que aceitou ou
-- quem lê o paciente na clínica); para os demais, false.
CREATE OR REPLACE FUNCTION public.clinic_link_purpose_active(p_link_id uuid, p_purpose text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.patient_child_links l
    JOIN LATERAL (SELECT r.granted FROM public.consent_records r
                   WHERE r.patient_link_id = l.id AND r.purpose = p_purpose
                   ORDER BY r.seq DESC LIMIT 1) last ON true
    WHERE l.id = p_link_id AND l.status = 'ativo' AND last.granted
      AND (auth.uid() IS NULL OR l.accepted_by_user_id = auth.uid() OR public.can_read_patient(l.patient_id)))
$$;
REVOKE ALL ON FUNCTION public.clinic_link_purpose_active(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clinic_link_purpose_active(uuid, text) TO authenticated, service_role;

COMMENT ON TABLE public.consent_records IS
  'LGPD art. 8 §2, 11 I, 14 §1/§5: livro append-only de consentimento (parental e vínculo com clínica). Sem IP. Gravação só por funções do servidor. A prova sobrevive à exclusão da conta por 5 anos (consent_evidence_holds).';
