import { DraftKeyController } from './draft-key.controller';
import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { JwtKeyService, jwtModuleOptions } from './jwt-keys.service';
import { SessionsService } from './sessions.service';
import { MfaService } from './mfa/mfa.service';
import { MfaController } from './mfa/mfa.controller';
import { SecurityAdminController } from './security-admin.controller';
import { DeviceController } from './device.controller';
import { DeviceCommandsService } from './device-commands.service';
import { DeviceDiagnosticsService } from './device-diagnostics.service';
import { DeviceHealthService } from './device-health.service';
import { DeviceHealthController } from './device-health.controller';
import { EmailModule } from '../email/email.module';
import { AuthService } from './auth.service';
import { CredentialService } from './credential.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { SessionActivityService } from './session-activity.service';

@Module({
  imports: [
    EmailModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      // Keys come from JwtKeyService (global SecurityModule): RS256/ES256 with a
      // `kid` header, or the legacy shared secret while migrating.
      useFactory: (keys: JwtKeyService) => jwtModuleOptions(keys),
      inject: [JwtKeyService],
    }),
  ],
  controllers: [DraftKeyController, AuthController, MfaController, SecurityAdminController, DeviceController, DeviceHealthController],
  providers: [
    AuthService,
    CredentialService,
    JwtStrategy,
    JwtAuthGuard,
    RolesGuard,
    SessionActivityService,
    SessionsService,
    MfaService,
    DeviceCommandsService,
    DeviceDiagnosticsService,
    DeviceHealthService,
  ],
  exports: [
    DeviceHealthService,
    AuthService,
    CredentialService,
    JwtStrategy,
    JwtAuthGuard,
    RolesGuard,
    SessionActivityService,
    SessionsService,
    MfaService,
    PassportModule,
    JwtModule,
  ],
})
export class AuthModule { }
