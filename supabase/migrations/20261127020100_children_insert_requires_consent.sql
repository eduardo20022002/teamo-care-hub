-- ============================================================================
-- security(lgpd): criança de responsável só entra com consentimento registrado
-- Missão S2 (27/11/2026). APLICAR SÓ DEPOIS do deploy do app que usa
-- createChildWithConsentServer (src/lib/consent.functions.ts); antes disso o
-- formulário antigo de cadastro de criança passaria a falhar.
--
-- * Remove a policy children_insert_own: o cliente não insere mais em children
--   pela API direta (o caminho é a ServerFn, que grava criança + consentimento
--   na mesma transação).
-- * Gatilho: criança com created_by_type = 'parent' só é inserida dentro de
--   create_child_with_parental_consent(), mesmo por service_role.
--   Crianças cadastradas por terapeuta (created_by_type = 'therapist') seguem
--   o fluxo atual; a base legal delas (art. 11, II, f - tutela da saúde, com o
--   profissional como controlador) depende de parecer jurídico.
-- ============================================================================

DROP POLICY IF EXISTS "children_insert_own" ON public.children;

CREATE OR REPLACE FUNCTION public.children_parent_insert_requires_consent()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.created_by_type = 'parent'
     AND coalesce(current_setting('teamo.consent_insert', true), '') <> 'on' THEN
    RAISE EXCEPTION 'CONSENT_REQUIRED: cadastro de criança exige o consentimento do responsável.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.children_parent_insert_requires_consent() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_children_parent_insert_requires_consent ON public.children;
CREATE TRIGGER trg_children_parent_insert_requires_consent
  BEFORE INSERT ON public.children
  FOR EACH ROW EXECUTE FUNCTION public.children_parent_insert_requires_consent();
