-- ─── Cron da campanha sem URL de produção fixa (doc 21, E2 27/11/2026) ──────
-- A migração 20260813020000_campaign_cron.sql agendava o pg_cron chamando
-- https://oguqnqdqqqzvfrdztykz.supabase.co (produção) em qualquer banco onde
-- fosse aplicada. Num banco de testes, isso faria o ambiente de testes chamar
-- a Edge Function de produção todo dia.
--
-- Agora o job lê a URL do projeto no Vault (`project_url`), no momento em que
-- roda. Regras:
--   * se o Vault tiver `project_url`, o job é (re)agendado e usa essa URL;
--   * se não tiver (ex.: banco de testes recém-criado), o job é REMOVIDO e
--     nada é chamado. Para ligar: inserir `project_url` e
--     `campaign_cron_token` no Vault e reaplicar este bloco.
-- Em produção o efeito é o mesmo de hoje, desde que `project_url` exista no
-- Vault antes da aplicação (aplicar em produção é nível C).

DO $mig$
DECLARE
  v_has_cron boolean := EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron');
  v_has_url  boolean;
BEGIN
  IF NOT v_has_cron THEN
    RAISE NOTICE 'pg_cron ausente: nada a fazer';
    RETURN;
  END IF;

  SELECT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'project_url')
    INTO v_has_url;

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'campaign-dispatch-daily') THEN
    PERFORM cron.unschedule('campaign-dispatch-daily');
  END IF;

  IF NOT v_has_url THEN
    RAISE NOTICE 'Vault sem project_url: campaign-dispatch-daily fica desligado';
    RETURN;
  END IF;

  PERFORM cron.schedule(
    'campaign-dispatch-daily',
    '0 12 * * *',
    $job$
    SELECT net.http_post(
      url     := (SELECT rtrim(decrypted_secret, '/') FROM vault.decrypted_secrets
                  WHERE name = 'project_url') || '/functions/v1/campaign-dispatch',
      headers := jsonb_build_object(
        'Content-Type',     'application/json',
        'x-campaign-token', (SELECT decrypted_secret FROM vault.decrypted_secrets
                             WHERE name = 'campaign_cron_token')
      ),
      body    := '{}'::jsonb
    );
    $job$
  );
END
$mig$;
