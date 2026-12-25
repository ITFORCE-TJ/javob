import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ENV } from '../config/config.module';
import { type Env } from '../config/env';

const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = 1 + IV_LENGTH + TAG_LENGTH;

export interface EncryptedSecret {
  /** Stored in a `Bytes` column (e.g. channels.credentials): version | iv | tag | ciphertext. */
  ciphertext: Buffer;
  /** Also stored next to it (e.g. channels.credentials_key_ver) for rotation queries. */
  keyVersion: number;
}

export class SecretDecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretDecryptionError';
  }
}

/**
 * AES-256-GCM for channel credentials (bot tokens, Meta tokens, WhatsApp PIN).
 *
 * `context` is authenticated but not stored (GCM additional data). Pass the owning row, e.g.
 * `channel:<id>`: a ciphertext copied to another row then fails to decrypt.
 * Rotation: set a new SECRETS_ENCRYPTION_KEY with a higher SECRETS_ENCRYPTION_KEY_VERSION, keep the
 * old key in SECRETS_ENCRYPTION_OLD_KEYS, re-encrypt rows whose key version is old, then drop it.
 * Never log plaintext or return it from the API.
 */
@Injectable()
export class SecretsCryptoService {
  private readonly currentVersion: number;
  private readonly keys: Map<number, Buffer>;

  constructor(
    @Inject(ENV)
    env: Pick<
      Env,
      'SECRETS_ENCRYPTION_KEY' | 'SECRETS_ENCRYPTION_KEY_VERSION' | 'SECRETS_ENCRYPTION_OLD_KEYS'
    >,
  ) {
    this.currentVersion = env.SECRETS_ENCRYPTION_KEY_VERSION;
    this.keys = new Map(env.SECRETS_ENCRYPTION_OLD_KEYS);
    this.keys.set(this.currentVersion, env.SECRETS_ENCRYPTION_KEY);
  }

  get keyVersion(): number {
    return this.currentVersion;
  }

  encrypt(plaintext: string | Buffer, context: string): EncryptedSecret {
    const key = this.keys.get(this.currentVersion)!;
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LENGTH });
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const header = Buffer.alloc(1);
    header.writeUInt8(this.currentVersion);
    return {
      ciphertext: Buffer.concat([header, iv, cipher.getAuthTag(), body]),
      keyVersion: this.currentVersion,
    };
  }

  decrypt(ciphertext: Uint8Array, context: string): Buffer {
    const data = Buffer.from(ciphertext);
    if (data.length < HEADER_LENGTH) throw new SecretDecryptionError('Ciphertext is too short');
    const version = data.readUInt8(0);
    const key = this.keys.get(version);
    if (!key) throw new SecretDecryptionError(`No key for version ${version}`);
    const iv = data.subarray(1, 1 + IV_LENGTH);
    const tag = data.subarray(1 + IV_LENGTH, HEADER_LENGTH);
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LENGTH });
      decipher.setAAD(Buffer.from(context, 'utf8'));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data.subarray(HEADER_LENGTH)), decipher.final()]);
    } catch {
      throw new SecretDecryptionError('Secret could not be decrypted (wrong key or context)');
    }
  }

  /** Channel credentials are a JSON object; these keep callers from handling raw buffers. */
  encryptJson(value: Record<string, unknown>, context: string): EncryptedSecret {
    return this.encrypt(JSON.stringify(value), context);
  }

  decryptJson<T extends Record<string, unknown>>(ciphertext: Uint8Array, context: string): T {
    return JSON.parse(this.decrypt(ciphertext, context).toString('utf8')) as T;
  }

  /** True when the row should be re-encrypted with the current key. */
  needsRotation(keyVersion: number): boolean {
    return keyVersion !== this.currentVersion;
  }
}
