-- Função RPC para agregar diagnósticos comórbidos das crianças.
-- Usada exclusivamente pelo painel admin via supabaseAdmin (service_role).
-- SECURITY DEFINER: executada com os privilégios do owner (postgres),
-- mas chamável apenas internamente via service_role — sem exposição ao cliente.

CREATE OR REPLACE FUNCTION public.get_diagnoses_stats()
RETURNS TABLE(diagnosis text, count bigint)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  -- Correção E2 (27/11/2026): a versão anterior agrupava por um alias de
  -- função set-returning (GROUP BY diagnosis), o que falha num banco limpo
  -- e impedia recriar o schema do zero (doc 22, achado N9). A expansão do
  -- array vai para um LATERAL; o resultado (diagnóstico, contagem) é o mesmo.
  SELECT
    d.diag      AS diagnosis,
    COUNT(*)    AS count
  FROM public.children c
  CROSS JOIN LATERAL jsonb_array_elements_text(c.diagnoses) AS d(diag)
  WHERE jsonb_typeof(c.diagnoses) = 'array'
  GROUP BY d.diag
  ORDER BY COUNT(*) DESC, d.diag
  LIMIT 10;
$$;

-- Revogar acesso público à função (apenas service_role pode chamar via supabaseAdmin)
REVOKE ALL ON FUNCTION public.get_diagnoses_stats() FROM PUBLIC, anon, authenticated;
