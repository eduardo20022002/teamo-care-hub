-- ============================================================================
-- R3-51 · Fatia 1 · Papéis da equipe e helpers de autorização por papel
--
-- Papéis (doc 51 §2): coordinator (coordenação), receptionist (recepção),
-- therapist (terapeuta), at (acompanhante terapêutico), supervisor
-- (supervisão ABA; inclui o que o terapeuta faz), billing (faturamento).
-- Um papel por pessoa por clínica (UNIQUE clinic_id,user_id já existe).
--
-- Corrige o achado A3 (doc 10): a policy clinic_members_update_own deixava o
-- próprio membro trocar o seu papel (autoelevação). O aceite de convite roda em
-- ServerFn com service_role (clinic.functions.ts), então a policy não é usada.
--
-- Helpers: SECURITY DEFINER só porque leem clinic_members/patient_care_team
-- sem recursão de RLS; respondem apenas sobre auth.uid(); search_path fixo;
-- EXECUTE só para authenticated e service_role (nunca anon/PUBLIC).
-- Só TEAmo - Dev até aprovação (produção = nível C).
-- ============================================================================

-- ── 1. Papéis ────────────────────────────────────────────────────────────────
ALTER TABLE public.clinic_members DROP CONSTRAINT IF EXISTS clinic_members_role_check;
ALTER TABLE public.clinic_members ADD CONSTRAINT clinic_members_role_check
  CHECK (role IN ('coordinator','receptionist','therapist','at','supervisor','billing'));

ALTER TABLE public.clinic_invites DROP CONSTRAINT IF EXISTS clinic_invites_role_check;
ALTER TABLE public.clinic_invites ADD CONSTRAINT clinic_invites_role_check
  CHECK (role IN ('coordinator','receptionist','therapist','at','supervisor','billing'));

-- Dados profissionais mínimos (doc 43 §2-3, doc 42 §7.2). AT, recepção e
-- psicopedagogia podem não ter conselho: tudo opcional.
ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS specialty      text CHECK (specialty IS NULL OR specialty IN
      ('aba','fono','to','psicologia','fisioterapia','psicomotricidade','musicoterapia','psicopedagogia','outra')),
  ADD COLUMN IF NOT EXISTS council_code   text CHECK (council_code IS NULL OR length(council_code) <= 10),
  ADD COLUMN IF NOT EXISTS council_number text CHECK (council_number IS NULL OR length(council_number) <= 20),
  ADD COLUMN IF NOT EXISTS council_state  char(2),
  ADD COLUMN IF NOT EXISTS cbo            char(6),
  ADD COLUMN IF NOT EXISTS archived_at    timestamptz;

-- ── 2. A3: sem autoelevação ──────────────────────────────────────────────────
DROP POLICY IF EXISTS clinic_members_update_own ON public.clinic_members;
DROP POLICY IF EXISTS clinic_members_update_coordinator ON public.clinic_members;
CREATE POLICY clinic_members_update_coordinator ON public.clinic_members
  FOR UPDATE TO authenticated
  USING (is_clinic_coordinator(clinic_id))
  WITH CHECK (is_clinic_coordinator(clinic_id));

-- Mesmo um coordenador não altera o próprio papel pelo cliente (evita
-- "rebaixar o último coordenador" e trocas sem trilha). service_role passa.
CREATE OR REPLACE FUNCTION public.clinic_members_block_self_role_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND OLD.user_id = auth.uid() THEN
    RAISE EXCEPTION 'Não é permitido alterar o próprio papel' USING ERRCODE = '42501';
  END IF;
  IF NEW.clinic_id IS DISTINCT FROM OLD.clinic_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'clinic_id/user_id são imutáveis' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.clinic_members_block_self_role_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_clinic_members_self_role ON public.clinic_members;
CREATE TRIGGER trg_clinic_members_self_role BEFORE UPDATE ON public.clinic_members
  FOR EACH ROW EXECUTE FUNCTION public.clinic_members_block_self_role_change();

-- ── 3. Helpers de papel ──────────────────────────────────────────────────────
-- Papel ativo do usuário corrente na clínica (NULL se não for membro ativo).
CREATE OR REPLACE FUNCTION public.clinic_role(p_clinic_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT m.role FROM public.clinic_members m
  WHERE m.clinic_id = p_clinic_id AND m.user_id = auth.uid()
    AND m.joined_at IS NOT NULL AND m.archived_at IS NULL
$$;

CREATE OR REPLACE FUNCTION public.has_clinic_role(p_clinic_id uuid, p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(public.clinic_role(p_clinic_id) = ANY (p_roles), false)
$$;

-- is_clinic_member/is_clinic_coordinator passam a ignorar membro arquivado.
CREATE OR REPLACE FUNCTION public.is_clinic_member(p_clinic_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.clinic_role(p_clinic_id) IS NOT NULL
$$;
CREATE OR REPLACE FUNCTION public.is_clinic_coordinator(p_clinic_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(public.clinic_role(p_clinic_id) = 'coordinator', false)
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.clinic_role(uuid)','public.has_clinic_role(uuid,text[])',
                           'public.is_clinic_member(uuid)','public.is_clinic_coordinator(uuid)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
