import { z } from 'zod';

/** Bot API token from @BotFather: "<bot id>:<35 chars>". */
export const connectTelegramBotSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^\d{5,15}:[A-Za-z0-9_-]{30,50}$/, 'Это не похоже на токен от @BotFather'),
});
export type ConnectTelegramBotInput = z.infer<typeof connectTelegramBotSchema>;
