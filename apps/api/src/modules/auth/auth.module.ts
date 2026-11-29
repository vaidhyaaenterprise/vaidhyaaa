import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module';
import { EmailModule } from '../email/email.module';
import { AdaptersModule } from '../../common/adapters/adapters.module';
import { PhoneVerificationController } from './phone-verification.controller';
import { PhoneVerificationService } from './phone-verification.service';

import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ClinicRegistrationService } from './clinic-registration.service';
import { MeController } from './me.controller';

@Module({
  imports: [DatabaseModule, EmailModule, AdaptersModule],
  controllers: [AuthController, MeController, PhoneVerificationController],
  providers: [AuthService, ClinicRegistrationService, PhoneVerificationService],
  exports: [AuthService],
})
export class AuthModule {}
