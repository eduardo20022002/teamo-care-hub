-- ============================================================================
-- security(db): pg_net fora do schema public (alerta 0014 do Security Advisor)
-- Missão S2 (27/11/2026). Testada no TEAmo - Dev em 27/11/2026.
--
-- pg_net não aceita ALTER EXTENSION ... SET SCHEMA; a extensão é recriada no
-- schema extensions. As funções continuam em net.* (net.http_post), então o job
-- campaign-dispatch-daily do pg_cron não muda. Perde apenas requisições ainda
-- pendentes na fila do pg_net: aplicar fora do horário do cron (12:00 UTC) e
-- conferir depois: SELECT to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)');
-- Rollback: DROP EXTENSION pg_net; CREATE EXTENSION pg_net WITH SCHEMA public;
-- ============================================================================
DROP EXTENSION IF EXISTS pg_net;
CREATE EXTENSION pg_net WITH SCHEMA extensions;
