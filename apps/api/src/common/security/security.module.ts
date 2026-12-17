import { Controller, Get, Global, Header, Module } from '@nestjs/common';
import { EmailModule } from '../../email/email.module';
import { FieldEncryptionService } from '../crypto/field-encryption.service';
import { PiiCodec } from '../crypto/pii-codec';
import { JwtKeyService } from '../../auth/jwt-keys.service';
import { SecurityEventsService } from './security-events.service';
import { PasswordPolicyService } from './password-policy.service';
import { DeviceTrackingService } from './device-tracking.service';

/** Public keys so other services can verify access tokens offline. */
@Controller('.well-known')
export class JwksController {
  constructor(private readonly keys: JwtKeyService) { }

  @Get('jwks.json')
  @Header('Cache-Control', 'public, max-age=300')
  jwks() {
    return this.keys.jwks();
  }
}

@Global()
@Module({
  imports: [EmailModule],
  controllers: [JwksController],
  providers: [
    FieldEncryptionService,
    PiiCodec,
    JwtKeyService,
    SecurityEventsService,
    PasswordPolicyService,
    DeviceTrackingService,
  ],
  exports: [
    FieldEncryptionService,
    PiiCodec,
    JwtKeyService,
    SecurityEventsService,
    PasswordPolicyService,
    DeviceTrackingService,
  ],
})
export class SecurityModule { }
