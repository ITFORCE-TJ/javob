import { Global, Module } from '@nestjs/common';
import { SecretsCryptoService } from './secrets-crypto.service';

/** Encryption of channel credentials at rest. Used by the channels module (week 2). */
@Global()
@Module({
  providers: [SecretsCryptoService],
  exports: [SecretsCryptoService],
})
export class CryptoModule {}
