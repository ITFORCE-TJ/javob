import '../load-env';
import { TelegramApi } from '../channels/adapters/telegram/telegram-api';
import { TELEGRAM_SHARED_ALLOWED_UPDATES } from '../channels/channels.service';
import { parseEnv } from '../config/env';

/**
 * One-time setup of the shared Telegram Business bot: points its webhook at
 * <PUBLIC_API_URL>/webhooks/telegram/javob with TELEGRAM_SHARED_WEBHOOK_SECRET.
 * Run after changing the API address or the secret:
 *   pnpm --filter @javob/api telegram:shared-webhook
 */
async function main(): Promise<void> {
  const env = parseEnv();
  if (!env.TELEGRAM_SHARED_BOT_TOKEN || !env.TELEGRAM_SHARED_WEBHOOK_SECRET) {
    throw new Error('Set TELEGRAM_SHARED_BOT_TOKEN and TELEGRAM_SHARED_WEBHOOK_SECRET first');
  }
  const api = new TelegramApi(env);
  const me = await api.getMe(env.TELEGRAM_SHARED_BOT_TOKEN);
  const url = `${env.PUBLIC_API_URL.replace(/\/+$/, '')}/webhooks/telegram/javob`;
  await api.call(env.TELEGRAM_SHARED_BOT_TOKEN, 'setWebhook', {
    url,
    secret_token: env.TELEGRAM_SHARED_WEBHOOK_SECRET,
    allowed_updates: TELEGRAM_SHARED_ALLOWED_UPDATES,
    max_connections: 40,
  });
  process.stdout.write(`Webhook of @${me.username ?? me.id} set to ${url}\n`);
  if (env.TELEGRAM_SHARED_BOT_USERNAME && env.TELEGRAM_SHARED_BOT_USERNAME !== me.username) {
    console.warn(`TELEGRAM_SHARED_BOT_USERNAME does not match the bot (@${me.username ?? '?'})`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
