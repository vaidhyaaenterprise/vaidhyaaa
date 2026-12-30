export const DTO_PACKAGE_VERSION = '0.1.0';

export * from './common';

export {
  PREDEFINED_CLINIC_SERVICES,
  findPredefinedClinicService,
  type PredefinedClinicService,
  type PredefinedClinicServiceKey,
} from './clinic-service';

export {
  createConversationSessionSchema,
  sendConversationMessageSchema,
  type CreateConversationSessionInput,
  type SendConversationMessageInput,
} from './conversation-api';

export {
  CLINIC_REGISTRATION_ADDRESS_MAX_LENGTH,
  createPlatformClinicNestedSchema,
  createPlatformClinicSchema,
  disableUserSchema,
  forgotPasswordSchema,
  inviteClinicAdminSchema,
  meClinicMembershipSchema,
  meResponseSchema,
  meUserSchema,
  parseCreatePlatformClinicBody,
  registerClinicAdminResponseSchema,
  registerClinicAdminSchema,
  requestDoctorPasswordResetSchema,
  requestOtpSchema,
  resendPasswordResetCodeSchema,
  resendVerificationCodeSchema,
  resetDoctorPasswordSchema,
  resetPasswordSchema,
  sendVerificationCodeSchema,
  updateMembershipSchema,
  verifyDoctorPasswordResetCodeSchema,
  verifyEmailSchema,
  verifyOtpSchema,
  verifyPasswordResetCodeSchema,
  type CreatePlatformClinicInput,
  type CreatePlatformClinicNestedInput,
  type DisableUserInput,
  type ForgotPasswordInput,
  type InviteClinicAdminInput,
  type MeResponse,
  type RegisterClinicAdminInput,
  type RegisterClinicAdminResponse,
  type RequestOtpInput,
  type ResetDoctorPasswordInput,
  type ResetPasswordInput,
  type ResendPasswordResetCodeInput,
  type ResendVerificationCodeInput,
  type SendVerificationCodeInput,
  type UpdateMembershipInput,
  type VerifyDoctorPasswordResetCodeInput,
  type VerifyEmailInput,
  type VerifyOtpInput,
  type VerifyPasswordResetCodeInput,
} from './auth';

export {
  changeTemporaryPasswordSchema,
  clinicUserResponseSchema,
  clinicLoginNameSchema,
  createClinicUserLoginSchema,
  inviteClinicUserSchema,
  loginWithUsernamePasswordSchema,
  updateClinicUserLoginSchema,
  type ClinicUserResponse,
  type CreateClinicUserLoginInput,
  type InviteClinicUserInput,
  type LoginWithUsernamePasswordInput,
  type UpdateClinicUserLoginInput,
} from './clinic-users';

export {
  agentNumberAssignmentSchema,
  clinicSettingsPatchSchema,
  clinicSettingsPutSchema,
  clinicSettingsResponseSchema,
  clinicSettingsSummarySchema,
  ANSWERING_MODES,
  type ClinicSettingsPatchInput,
  type ClinicSettingsPutInput,
  type ClinicSettingsResponse,
  type ClinicSettingsSummary,
  type AgentNumberStatus,
} from './clinic-settings';

export {
  clinicNameSchema,
  clinicProfilePatchSchema,
  clinicProfileDetailsSchema,
  clinicProfileResponseSchema,
  clinicProfileSaveSchema,
  type ClinicProfilePatchInput,
  type ClinicProfileResponse,
} from './clinic-profile';

export {
  createDoctorSchema,
  doctorResponseSchema,
  linkDoctorLoginSchema,
  updateDoctorSchema,
  type CreateDoctorInput,
  type DoctorResponse,
  type LinkDoctorLoginInput,
  type UpdateDoctorInput,
} from './doctor';

export {
  addDoctorScheduleWindowSchema,
  disableDoctorScheduleWindowSchema,
  doctorScheduleResponseSchema,
  patchDoctorScheduleWindowSchema,
  replaceDoctorSchedulesSchema,
  type AddDoctorScheduleWindowInput,
  type DoctorScheduleResponse,
  type PatchDoctorScheduleWindowInput,
  type ReplaceDoctorSchedulesInput,
} from './doctor-schedule';

export {
  createDoctorServiceMappingSchema,
  doctorServiceMappingResponseSchema,
  updateDoctorServiceMappingSchema,
  type CreateDoctorServiceMappingInput,
  type DoctorServiceMappingResponse,
  type UpdateDoctorServiceMappingInput,
} from './doctor-service-mapping';

export {
  bookingRuleResponseSchema,
  MIN_SLOT_DURATION_MINUTES,
  BOOKING_HORIZON_DAYS,
  createBookingRuleSchema,
  updateBookingRuleSchema,
  type BookingRuleResponse,
  type CreateBookingRuleInput,
  type UpdateBookingRuleInput,
} from './doctor-service-booking-rule';

export {
  addClinicHoursWindowSchema,
  clinicHolidayResponseSchema,
  clinicHoursResponseSchema,
  createClinicHolidaySchema,
  disableClinicHoursWindowSchema,
  patchClinicHolidaySchema,
  patchClinicHoursWindowSchema,
  replaceClinicHoursSchema,
  type AddClinicHoursWindowInput,
  type ClinicHolidayResponse,
  type ClinicHoursResponse,
  type CreateClinicHolidayInput,
  type PatchClinicHolidayInput,
  type PatchClinicHoursWindowInput,
  type ReplaceClinicHoursInput,
} from './clinic-hours-holidays';

export {
  APPOINTMENT_ACTIVITY_RETENTION_DAYS,
  DASHBOARD_NEXT_APPOINTMENTS_LIMIT,
  appointmentResponseSchema,
  createAppointmentRequestSchema,
  manualAppointmentCreateSchema,
  markAppointmentVisitedSchema,
  patchAppointmentRequestSchema,
  rescheduleAppointmentSchema,
  updateAppointmentPatientNameSchema,
  updateAppointmentStatusSchema,
  type AppointmentResponse,
  type CreateAppointmentRequestInput,
  type DashboardAppointmentRow,
  type DashboardAppointmentsResponse,
  type ManualAppointmentCreateInput,
  type MarkAppointmentVisitedInput,
  type PatchAppointmentRequestInput,
  type RescheduleAppointmentInput,
  type UpdateAppointmentPatientNameInput,
  type UpdateAppointmentStatusInput,
} from './appointment';

export {
  appointmentActionRequestResponseSchema,
  createAppointmentActionRequestSchema,
  patchAppointmentActionRequestSchema,
  resolveAppointmentActionRequestSchema,
  type AppointmentActionRequestResponse,
  type CreateAppointmentActionRequestInput,
  type PatchAppointmentActionRequestInput,
  type ResolveAppointmentActionRequestInput,
} from './appointment-action-request';

export {
  conflictPreviewResponseSchema,
  scheduleConflictAppointmentSchema,
  scheduleConflictItemSchema,
  type ConflictPreviewResponse,
  type ScheduleConflictAppointment,
  type ScheduleConflictItem,
} from './conflicts';

export {
  CLINIC_REQUESTED_PLAN_MAX_LENGTH,
  CLINIC_SUBSCRIPTION_PLANS,
  CLINIC_SUBSCRIPTION_UPGRADE_EVENT,
  PORTAL_ACTIVITY_RETENTION_DAYS,
  clinicDailyVoiceUsageResponseSchema,
  clinicLanguageItemSchema,
  clinicLanguagesResponseSchema,
  clinicPlanLimitsSchema,
  clinicSubscriptionPlanSchema,
  clinicSubscriptionResponseSchema,
  clinicSubscriptionUpgradeRequestSchema,
  clinicUsageResponseSchema,
  formatClinicUpgradeRequestSubject,
  platformSubscriptionChangeSchema,
  replaceClinicLanguagesSchema,
  supportedLanguageResponseSchema,
  type ClinicDailyVoiceUsageResponse,
  type ClinicLanguagesResponse,
  type ClinicPlanLimits,
  type ClinicSubscriptionPlan,
  type ClinicSubscriptionResponse,
  type ClinicSubscriptionUpgradeRequest,
  type ClinicUsageResponse,
  type PlatformSubscriptionChangeInput,
  type ReplaceClinicLanguagesInput,
} from './clinic-languages-subscription';

export {
  conversationMessageResponseSchema,
  conversationSessionResponseSchema,
  createConversationMessageSchema,
  type ConversationMessageResponse,
  type ConversationSessionResponse,
  type CreateConversationMessageInput,
} from './conversation-message';

export {
  bulkApproveKnowledgeEntriesSchema,
  createKnowledgeSectionSchema,
  createKnowledgeEntrySchema,
  knowledgeEntryResponseSchema,
  knowledgeFileResponseSchema,
  knowledgeTranslationResponseSchema,
  patchKnowledgeEntrySchema,
  updateKnowledgeSectionSchema,
  type BulkApproveKnowledgeEntriesInput,
  type CreateKnowledgeSectionInput,
  type CreateKnowledgeEntryInput,
  type KnowledgeEntryResponse,
  type KnowledgeFileResponse,
  type KnowledgeTranslationResponse,
  type PatchKnowledgeEntryInput,
  type UpdateKnowledgeSectionInput,
} from './knowledge';

export {
  exportNluReviewItemsSchema,
  nluReviewCaptureReasonSchema,
  nluReviewStatusSchema,
  patchNluReviewItemSchema,
  type NluReviewExportCase,
  type PatchNluReviewItemInput,
} from './nlu-review';

export {
  addLanguagePackWordsSchema,
  createLanguagePackSchema,
  createReviewedExampleSchema,
  type AddLanguagePackWordsInput,
  type CreateLanguagePackInput,
  type CreateReviewedExampleInput,
} from './reviewed-examples';

export {
  callInboxItemSchema,
  callInboxListResponseSchema,
  callInboxOutcomeSchema,
  callInboxSourceSchema,
  callTranscriptEntrySchema,
  callInboxTranscriptResponseSchema,
  CALL_INBOX_OUTCOMES,
  normalizeCallInboxOutcome,
  type CallInboxItem,
  type CallInboxListResponse,
  type CallInboxTranscriptResponse,
  type CallInboxOutcome,
  type CallInboxSource,
  type CallTranscriptEntry,
} from './call-inbox';

export {
  voiceCallEventSchema,
  voiceIncomingCallResponseSchema,
  voiceIncomingCallSchema,
  voiceRecordingReadySchema,
  voiceTranscriptTurnSchema,
  type VoiceCallEventInput,
  type VoiceIncomingCallInput,
  type VoiceIncomingCallResponse,
  type VoiceRecordingReadyInput,
  type VoiceTranscriptTurnInput,
} from './voice-api';

export {
  createNotificationEventSchema,
  notificationEventResponseSchema,
  type CreateNotificationEventInput,
  type NotificationEventResponse,
} from './notification';
