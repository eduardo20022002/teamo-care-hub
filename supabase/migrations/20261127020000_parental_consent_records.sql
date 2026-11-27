-- ============================================================================
-- security(lgpd): registro de consentimento parental no servidor (#5, P6 do RIPD)
-- Missão S2 (27/11/2026) · Segurança e LGPD TEAmo
--
-- LGPD art. 8 §2 (ônus da prova do consentimento é do controlador), art. 11 I,
-- art. 14 §1 (consentimento específico e destacado de um dos pais/responsável)
-- e §5 (esforço razoável de verificação).
--
-- * consent_terms: versões do termo, com hash SHA-256 do texto exibido.
-- * consent_records: livro append-only. Uma linha por finalidade e por evento
--   (concessão ou revogação). Ninguém altera; só a exclusão da conta (cascata)
--   apaga.
-- * Gravação SÓ pelas funções abaixo, executáveis apenas por service_role
--   (chamadas pelas ServerFns em src/lib/consent.functions.ts).
-- * O responsável lê os próprios registros (RLS, TO authenticated).
-- Compatível com o app atual: nada muda para quem não chama as funções novas.
-- A trava de cadastro de criança sem consentimento é a migração seguinte
-- (20261127020100), aplicada só depois do deploy do app novo.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.consent_terms (
  kind          text        NOT NULL,
  version       text        NOT NULL,
  text_sha256   text        NOT NULL CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
  published_at  timestamptz NOT NULL DEFAULT now(),
  retired_at    timestamptz,
  PRIMARY KEY (kind, version)
);
ALTER TABLE public.consent_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.consent_terms FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.consent_terms TO service_role;
GRANT SELECT ON public.consent_terms TO authenticated;
DROP POLICY IF EXISTS consent_terms_read ON public.consent_terms;
CREATE POLICY consent_terms_read ON public.consent_terms FOR SELECT TO authenticated USING (true);

-- Hash de src/lib/consent-terms.ts (PARENTAL_CONSENT_FULL_TEXT, versão 2026-11-27.v1).
-- O teste parental-consent.test.ts confere que bate com o texto do código.
INSERT INTO public.consent_terms (kind, version, text_sha256)
VALUES ('consentimento_parental', '2026-11-27.v1', '7de90d6067b6b736d32ea8bc547004d5e640dc6cc6ad8ed71db0e14598d97cb9')
ON CONFLICT (kind, version) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.consent_records (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                   bigint      GENERATED ALWAYS AS IDENTITY,
  user_id               uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  child_id              uuid        REFERENCES public.children(id) ON DELETE CASCADE,
  term_kind             text        NOT NULL,
  term_version          text        NOT NULL,
  term_sha256           text        NOT NULL,
  purpose               text        NOT NULL CHECK (purpose IN
                          ('dados_saude_crianca','compartilhar_profissionais','compartilhar_link_externo','comunicacoes')),
  granted               boolean     NOT NULL,
  legal_basis           text        NOT NULL CHECK (legal_basis IN ('lgpd_art11_I_art14_par1','lgpd_art7_I')),
  guardian_declaration  boolean     NOT NULL,
  verification_method   text,
  ip_hash               text        CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{16}$'),
  user_agent            text        CHECK (user_agent IS NULL OR length(user_agent) <= 300),
  source                text        NOT NULL CHECK (source IN ('cadastro_crianca','perfil','novo_aceite')),
  created_at            timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (term_kind, term_version) REFERENCES public.consent_terms(kind, version)
);
CREATE INDEX IF NOT EXISTS consent_records_user_child_idx
  ON public.consent_records (user_id, child_id, purpose, created_at DESC);

ALTER TABLE public.consent_records ENABLE ROW LEVEL SECURITY;
-- Nem service_role escreve direto: só as funções abaixo (dono) gravam.
REVOKE ALL ON public.consent_records FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.consent_records TO authenticated, service_role;
DROP POLICY IF EXISTS consent_records_select_own ON public.consent_records;
CREATE POLICY consent_records_select_own ON public.consent_records
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Append-only: nem service_role altera; DELETE só pela cascata de exclusão de conta/criança.
CREATE OR REPLACE FUNCTION public.consent_records_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD; -- veio de ON DELETE CASCADE (conta ou criança excluída)
  END IF;
  RAISE EXCEPTION 'consent_records é append-only (%).', TG_OP USING ERRCODE = '42501';
END $$;
REVOKE EXECUTE ON FUNCTION public.consent_records_append_only() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_consent_records_append_only ON public.consent_records;
CREATE TRIGGER trg_consent_records_append_only
  BEFORE UPDATE OR DELETE ON public.consent_records
  FOR EACH ROW EXECUTE FUNCTION public.consent_records_append_only();

-- Estado atual: último evento por (usuário, criança, finalidade). seq ordena
-- eventos da mesma transação (now() seria igual).
CREATE OR REPLACE VIEW public.current_parental_consents
WITH (security_invoker = true) AS
SELECT DISTINCT ON (user_id, child_id, purpose)
  user_id, child_id, purpose, granted, term_version, legal_basis, created_at
FROM public.consent_records
ORDER BY user_id, child_id, purpose, seq DESC;
REVOKE ALL ON public.current_parental_consents FROM PUBLIC, anon;
GRANT SELECT ON public.current_parental_consents TO authenticated, service_role;

-- Validação comum (versão vigente + hash do texto + declaração + finalidades).
CREATE OR REPLACE FUNCTION public._insert_parental_consent(
  p_user_id uuid, p_child_id uuid, p_term_kind text, p_term_version text, p_term_sha256 text,
  p_purposes jsonb, p_guardian_declaration boolean, p_verification_method text,
  p_ip_hash text, p_user_agent text, p_source text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  r jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.consent_terms t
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
    INSERT INTO public.consent_records (
      user_id, child_id, term_kind, term_version, term_sha256, purpose, granted, legal_basis,
      guardian_declaration, verification_method, ip_hash, user_agent, source)
    VALUES (
      p_user_id, p_child_id, p_term_kind, p_term_version, p_term_sha256,
      r->>'purpose', (r->>'granted')::boolean, r->>'legal_basis',
      true, left(p_verification_method, 80), p_ip_hash, left(p_user_agent, 300), p_source);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public._insert_parental_consent(uuid, uuid, text, text, text, jsonb, boolean, text, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- Cadastro da criança + consentimento numa transação.
CREATE OR REPLACE FUNCTION public.create_child_with_parental_consent(
  p_user_id uuid, p_name text, p_birth_date date, p_diagnoses jsonb, p_relation text,
  p_term_kind text, p_term_version text, p_term_sha256 text, p_purposes jsonb,
  p_guardian_declaration boolean, p_verification_method text, p_ip_hash text,
  p_user_agent text, p_source text
) RETURNS public.children LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_child public.children;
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
    p_purposes, p_guardian_declaration, p_verification_method, p_ip_hash, p_user_agent, p_source);
  RETURN v_child;
END $$;
REVOKE EXECUTE ON FUNCTION public.create_child_with_parental_consent(uuid, text, date, jsonb, text, text, text, text, jsonb, boolean, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_child_with_parental_consent(uuid, text, date, jsonb, text, text, text, text, jsonb, boolean, text, text, text, text)
  TO service_role;

-- Novo aceite / mudança / revogação para criança já cadastrada (só do próprio responsável).
CREATE OR REPLACE FUNCTION public.record_parental_consent(
  p_user_id uuid, p_child_id uuid, p_term_kind text, p_term_version text, p_term_sha256 text,
  p_purposes jsonb, p_guardian_declaration boolean, p_verification_method text,
  p_ip_hash text, p_user_agent text, p_source text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.children c WHERE c.id = p_child_id AND c.user_id = p_user_id) THEN
    RAISE EXCEPTION 'CONSENT_CHILD_NOT_OWNED' USING ERRCODE = '42501';
  END IF;
  PERFORM public._insert_parental_consent(p_user_id, p_child_id, p_term_kind, p_term_version, p_term_sha256,
    p_purposes, p_guardian_declaration, p_verification_method, p_ip_hash, p_user_agent, p_source);
END $$;
REVOKE EXECUTE ON FUNCTION public.record_parental_consent(uuid, uuid, text, text, text, jsonb, boolean, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_parental_consent(uuid, uuid, text, text, text, jsonb, boolean, text, text, text, text)
  TO service_role;

COMMENT ON TABLE public.consent_records IS
  'LGPD art. 8 §2, 11 I, 14 §1/§5: livro append-only de consentimento parental. Gravação só via create_child_with_parental_consent / record_parental_consent (service_role).';
