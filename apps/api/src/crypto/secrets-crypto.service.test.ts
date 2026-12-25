import { describe, expect, it } from 'vitest';
import { SecretDecryptionError, SecretsCryptoService } from './secrets-crypto.service';

const keyA = Buffer.alloc(32, 1);
const keyB = Buffer.alloc(32, 2);
const v1 = new SecretsCryptoService({
  SECRETS_ENCRYPTION_KEY: keyA,
  SECRETS_ENCRYPTION_KEY_VERSION: 1,
  SECRETS_ENCRYPTION_OLD_KEYS: new Map(),
});

describe('SecretsCryptoService', () => {
  it('round-trips JSON credentials and never stores plaintext', () => {
    const { ciphertext, keyVersion } = v1.encryptJson({ botToken: '123:ABC' }, 'channel:1');
    expect(keyVersion).toBe(1);
    expect(ciphertext.includes(Buffer.from('123:ABC'))).toBe(false);
    expect(v1.decryptJson(ciphertext, 'channel:1')).toEqual({ botToken: '123:ABC' });
  });

  it('uses a fresh IV every time', () => {
    expect(v1.encrypt('same', 'c').ciphertext.equals(v1.encrypt('same', 'c').ciphertext)).toBe(
      false,
    );
  });

  it('fails when the ciphertext is moved to another row or tampered with', () => {
    const { ciphertext } = v1.encrypt('secret', 'channel:1');
    expect(() => v1.decrypt(ciphertext, 'channel:2')).toThrow(SecretDecryptionError);
    const tampered = Buffer.from(ciphertext);
    tampered[tampered.length - 1]! ^= 0xff;
    expect(() => v1.decrypt(tampered, 'channel:1')).toThrow(SecretDecryptionError);
    expect(() => v1.decrypt(Buffer.alloc(5), 'channel:1')).toThrow(SecretDecryptionError);
  });

  it('decrypts old ciphertexts after key rotation and flags them', () => {
    const old = v1.encrypt('secret', 'c');
    const v2 = new SecretsCryptoService({
      SECRETS_ENCRYPTION_KEY: keyB,
      SECRETS_ENCRYPTION_KEY_VERSION: 2,
      SECRETS_ENCRYPTION_OLD_KEYS: new Map([[1, keyA]]),
    });
    expect(v2.decrypt(old.ciphertext, 'c').toString()).toBe('secret');
    expect(v2.needsRotation(old.keyVersion)).toBe(true);
    expect(v2.encrypt('x', 'c').keyVersion).toBe(2);

    const withoutOld = new SecretsCryptoService({
      SECRETS_ENCRYPTION_KEY: keyB,
      SECRETS_ENCRYPTION_KEY_VERSION: 2,
      SECRETS_ENCRYPTION_OLD_KEYS: new Map(),
    });
    expect(() => withoutOld.decrypt(old.ciphertext, 'c')).toThrow(/No key for version 1/);
  });
});
