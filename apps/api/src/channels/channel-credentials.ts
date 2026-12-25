import { Injectable } from '@nestjs/common';
import { SecretsCryptoService } from '../crypto/secrets-crypto.service';

/** Encrypts and decrypts channels.credentials, bound to the channel row (AAD "channel:<id>"). */
@Injectable()
export class ChannelCredentials {
  constructor(private readonly crypto: SecretsCryptoService) {}

  seal(
    channelId: string,
    value: Record<string, unknown>,
  ): { credentials: Uint8Array<ArrayBuffer>; credentialsKeyVer: number } {
    const secret = this.crypto.encryptJson(value, `channel:${channelId}`);
    // Prisma's Bytes type is Uint8Array<ArrayBuffer>; a Buffer may sit on a shared pool.
    return { credentials: new Uint8Array(secret.ciphertext), credentialsKeyVer: secret.keyVersion };
  }

  open(channelId: string, credentials: Uint8Array | null): Record<string, unknown> | null {
    if (!credentials) return null;
    return this.crypto.decryptJson(credentials, `channel:${channelId}`);
  }
}
