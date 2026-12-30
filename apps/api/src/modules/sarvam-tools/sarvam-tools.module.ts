import { Module } from '@nestjs/common';
import { AdaptersModule } from '../../common/adapters/adapters.module';
import { BookingModule } from '../booking/booking.module';
import { ClinicSetupModule } from '../clinic-setup/clinic-setup.module';
import { DatabaseModule } from '../database/database.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { PatientActionModule } from '../patient-action/patient-action.module';
import { SlotsModule } from '../slots/slots.module';
import { SarvamCallWebhookController } from './sarvam-call-webhook.controller';
import { SarvamCallWebhookService } from './sarvam-call-webhook.service';
import { SarvamToolsController } from './sarvam-tools.controller';

@Module({
  imports: [
    DatabaseModule,
    SlotsModule,
    BookingModule,
    ClinicSetupModule,
    KnowledgeModule,
    PatientActionModule,
    AdaptersModule,
  ],
  controllers: [SarvamToolsController, SarvamCallWebhookController],
  providers: [SarvamCallWebhookService],
})
export class SarvamToolsModule {}
