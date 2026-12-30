'use client';

import { formatDoctorName, stripDoctorPrefix } from '@/lib/doctor-name';

import { PREDEFINED_CLINIC_SERVICES, findPredefinedClinicService } from '@vaidya/shared';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { DigitsInput } from '@/components/ui/DigitsInput';
import { RemoveIconButton } from '@/components/ui/RemoveIconButton';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { ApiRequestError } from '@/lib/api/client';
import {
  createDoctor,
  createDoctorService,
  createService,
  deleteDoctor,
  fetchDoctorServices,
  fetchDoctors,
  fetchServices,
  patchDoctor,
  patchDoctorService,
  patchService,
} from '@/lib/api/clinic-clinical';
import type { ClinicSetupSnapshot } from '@/lib/clinic-setup-status';
import { ClinicSetupSnapshotContext } from './ClinicSetupSnapshotContext';
import { isAbortError, useAbortableLoad } from './useAbortableLoad';
import { notifyClinicDoctorDetailsUpdated } from './clinicSetupEvents';

type Doctor = {
  id: string;
  name: string;
  specialization: string;
  serviceId: string;
  serviceKey: string;
  serviceName: string;
  fee: number | string;
  active: boolean;
  userId: string | null;
};

type Service = {
  id: string;
  key: string;
  name: string;
  active: boolean;
};

type DoctorServiceMapping = {
  id: string;
  doctorId: string;
  serviceId: string;
  fee: number;
  active: boolean;
};

type DoctorManagementProps = {
  addDoctorRequest?: number;
};

function createDoctorDraft(index: number): Doctor {
  return {
    id: `new-${Date.now()}-${index}`,
    name: '',
    specialization: '',
    serviceId: '',
    serviceKey: '',
    serviceName: '',
    fee: 0,
    active: true,
    userId: null,
  };
}

function displayServiceName(serviceKey: string, fallback: string): string {
  return findPredefinedClinicService(serviceKey)?.service_name ?? (fallback || 'Unassigned');
}

export function DoctorManagement({ addDoctorRequest = 0 }: DoctorManagementProps = {}) {
  const { effectiveRole } = useAuth();
  const clinicId = useActiveClinicId();
  const isAdmin = effectiveRole === 'admin';
  const readSetupSnapshot = useContext(ClinicSetupSnapshotContext);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [doctorServiceMappings, setDoctorServiceMappings] = useState<DoctorServiceMapping[]>([]);
  const [tempDoctors, setTempDoctors] = useState<Doctor[]>([]);
  const [deletedDoctorIds, setDeletedDoctorIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [togglingDoctorId, setTogglingDoctorId] = useState<string | null>(null);
  const [availabilityError, setAvailabilityError] = useState<{
    doctorId: string;
    message: string;
  } | null>(null);
  const handledAddDoctorRequestRef = useRef(0);
  const shouldFocusDoctorNameRef = useRef(false);
  const doctorNameInputRef = useRef<HTMLInputElement | null>(null);
  const availabilityMutationRef = useRef<symbol | null>(null);
  const { beginLoad, cancelLoad, isActive } = useAbortableLoad(JSON.stringify([clinicId, isAdmin]));

  const loadData = useCallback(
    async (showLoading = true, snapshot?: ClinicSetupSnapshot) => {
      const request = beginLoad();
      if (!request) {
        return;
      }

      if (!isAdmin || !clinicId) {
        if (request.isCurrent()) {
          setDoctors([]);
          setServices([]);
          setDoctorServiceMappings([]);
          setTempDoctors([]);
          setLoading(false);
        }
        return;
      }

      if (showLoading) {
        setLoading(true);
      }
      setError(null);

      try {
        const [doctorRows, serviceRows, mappingRows] = snapshot
          ? [snapshot.doctors, snapshot.services, snapshot.mappings]
          : await Promise.all([
              fetchDoctors(clinicId, request.signal),
              fetchServices(clinicId, request.signal),
              fetchDoctorServices(clinicId, request.signal),
            ]);
        if (!request.isCurrent()) {
          return;
        }

        const mappedServices = serviceRows.map((row) => ({
          id: row.id,
          key: row.service_key,
          name: row.service_name,
          active: row.active,
        }));

        const mappedMappings = mappingRows.map((row) => ({
          id: row.id,
          doctorId: row.doctor_id,
          serviceId: row.clinic_service_id,
          fee: row.consultation_fee_amount ? Number.parseFloat(row.consultation_fee_amount) : 0,
          active: row.active,
        }));

        const mappedDoctors = doctorRows.map((row) => {
          const mapping =
            mappedMappings.find((entry) => entry.doctorId === row.id && entry.active) ??
            mappedMappings.find((entry) => entry.doctorId === row.id);
          const service = mapping
            ? mappedServices.find((entry) => entry.id === mapping.serviceId)
            : undefined;

          return {
            id: row.id,
            name: row.name,
            specialization: row.qualification ?? '',
            serviceId: mapping?.serviceId ?? '',
            serviceKey: service?.key ?? '',
            serviceName: service?.name ?? '',
            fee: mapping?.fee ?? 0,
            active: row.active && (mapping?.active ?? true),
            userId: row.user_id,
          };
        });

        setDoctors(mappedDoctors);
        setServices(mappedServices);
        setDoctorServiceMappings(mappedMappings);
        setTempDoctors(mappedDoctors);
        setDeletedDoctorIds([]);
      } catch (err) {
        if (!request.isCurrent() || isAbortError(err)) {
          return;
        }
        setError(
          err instanceof ApiRequestError
            ? err.apiError.message
            : 'Failed to load doctors and services.',
        );
      } finally {
        if (showLoading && request.isCurrent()) {
          setLoading(false);
        }
      }
    },
    [beginLoad, clinicId, isAdmin],
  );

  useEffect(() => {
    setIsEditing(false);
    setDeletedDoctorIds([]);
    setError(null);
    setSaving(false);
    setTogglingDoctorId(null);
    setAvailabilityError(null);
    availabilityMutationRef.current = null;
    void loadData(true, readSetupSnapshot());
    return cancelLoad;
  }, [cancelLoad, loadData, readSetupSnapshot]);

  const handleEdit = () => {
    setTempDoctors(doctors.map((doctor) => ({ ...doctor, name: stripDoctorPrefix(doctor.name) })));
    setDeletedDoctorIds([]);
    setError(null);
    setAvailabilityError(null);
    setIsEditing(true);
  };

  const handleCancel = () => {
    setTempDoctors(doctors.map((doctor) => ({ ...doctor, name: stripDoctorPrefix(doctor.name) })));
    setDeletedDoctorIds([]);
    setError(null);
    setIsEditing(false);
  };

  const handleSave = async () => {
    if (!clinicId || !isActive()) {
      return;
    }

    setError(null);
    setSaving(true);

    try {
      const doctorsToSave = tempDoctors.filter(
        (doctor) => !doctor.id.startsWith('new-') || doctor.name.trim().length > 0,
      );

      for (const doctor of doctorsToSave) {
        const doctorName = stripDoctorPrefix(doctor.name);
        if (!doctorName) {
          throw new Error('Doctor name cannot be empty.');
        }
        if (!doctor.serviceKey) {
          throw new Error(`Select a service for ${formatDoctorName(doctorName)}.`);
        }
        if (
          String(doctor.fee).trim() === '' ||
          !Number.isFinite(Number(doctor.fee)) ||
          Number(doctor.fee) < 0
        ) {
          throw new Error(`Enter a valid consultation fee for ${formatDoctorName(doctorName)}.`);
        }
        if (
          !findPredefinedClinicService(doctor.serviceKey) &&
          !services.some((service) => service.key === doctor.serviceKey)
        ) {
          throw new Error(`Select a predefined service for ${formatDoctorName(doctorName)}.`);
        }
      }

      const serviceIdByKey = new Map(services.map((service) => [service.key, service.id]));
      const selectedServiceKeys = [...new Set(doctorsToSave.map((doctor) => doctor.serviceKey))];
      const activeServiceKeys = new Set(
        doctorsToSave.filter((doctor) => doctor.active).map((doctor) => doctor.serviceKey),
      );

      for (const serviceKey of selectedServiceKeys) {
        const predefinedService = findPredefinedClinicService(serviceKey);
        const existingService = services.find((service) => service.key === serviceKey);
        const shouldBeActive = activeServiceKeys.has(serviceKey);

        if (!predefinedService) {
          if (!existingService) {
            throw new Error('Select one of the predefined services.');
          }
          serviceIdByKey.set(serviceKey, existingService.id);
          if (existingService.active !== shouldBeActive) {
            if (!isActive()) {
              return;
            }
            await patchService(clinicId, existingService.id, { active: shouldBeActive });
            if (!isActive()) {
              return;
            }
          }
          continue;
        }

        if (existingService) {
          serviceIdByKey.set(serviceKey, existingService.id);
          if (
            existingService.name !== predefinedService.service_name ||
            existingService.active !== shouldBeActive
          ) {
            if (!isActive()) {
              return;
            }
            await patchService(clinicId, existingService.id, {
              service_name: predefinedService.service_name,
              active: shouldBeActive,
            });
            if (!isActive()) {
              return;
            }
          }
          continue;
        }

        if (!isActive()) {
          return;
        }
        const createdService = await createService(clinicId, {
          service_key: predefinedService.service_key,
          service_name: predefinedService.service_name,
          active: shouldBeActive,
        });
        if (!isActive()) {
          return;
        }
        serviceIdByKey.set(serviceKey, createdService.id);
      }

      for (const doctor of doctorsToSave) {
        const doctorName = stripDoctorPrefix(doctor.name);
        const resolvedServiceId = serviceIdByKey.get(doctor.serviceKey);
        if (!resolvedServiceId) {
          throw new Error(
            `Could not save the selected service for ${formatDoctorName(doctorName)}.`,
          );
        }

        const consultationFeeAmount = Number(doctor.fee);

        if (doctor.id.startsWith('new-')) {
          if (!isActive()) {
            return;
          }
          const createdDoctor = await createDoctor(clinicId, {
            name: doctorName,
            ...(doctor.specialization.trim()
              ? { qualification: doctor.specialization.trim() }
              : {}),
          });
          if (!isActive()) {
            return;
          }

          await createDoctorService(clinicId, {
            doctor_id: createdDoctor.id,
            clinic_service_id: resolvedServiceId,
            consultation_fee_amount: consultationFeeAmount,
            active: doctor.active,
          });
          if (!isActive()) {
            return;
          }
          continue;
        }

        const persistedDoctor = doctors.find((entry) => entry.id === doctor.id);
        if (
          persistedDoctor &&
          (stripDoctorPrefix(persistedDoctor.name) !== doctorName ||
            persistedDoctor.specialization !== doctor.specialization.trim())
        ) {
          if (!isActive()) {
            return;
          }
          await patchDoctor(clinicId, doctor.id, {
            name: doctorName,
            qualification: doctor.specialization.trim(),
          });
          if (!isActive()) {
            return;
          }
        }

        const doctorMappings = doctorServiceMappings.filter(
          (mapping) => mapping.doctorId === doctor.id,
        );
        const targetMapping = doctorMappings.find(
          (mapping) => mapping.serviceId === resolvedServiceId,
        );

        if (targetMapping) {
          if (
            targetMapping.active !== doctor.active ||
            targetMapping.fee !== consultationFeeAmount
          ) {
            if (!isActive()) {
              return;
            }
            await patchDoctorService(clinicId, targetMapping.id, {
              consultation_fee_amount: consultationFeeAmount,
              active: doctor.active,
            });
            if (!isActive()) {
              return;
            }
          }
        } else {
          if (!isActive()) {
            return;
          }
          await createDoctorService(clinicId, {
            doctor_id: doctor.id,
            clinic_service_id: resolvedServiceId,
            consultation_fee_amount: consultationFeeAmount,
            active: doctor.active,
          });
          if (!isActive()) {
            return;
          }
        }

        const mappingsToDisable = doctorMappings.filter(
          (mapping) => mapping.active && mapping.serviceId !== resolvedServiceId,
        );
        for (const mapping of mappingsToDisable) {
          if (!isActive()) {
            return;
          }
          await patchDoctorService(clinicId, mapping.id, { active: false });
          if (!isActive()) {
            return;
          }
        }
      }

      const selectedServiceKeySet = new Set(selectedServiceKeys);
      for (const service of services) {
        if (!selectedServiceKeySet.has(service.key) && service.active) {
          if (!isActive()) {
            return;
          }
          await patchService(clinicId, service.id, { active: false });
          if (!isActive()) {
            return;
          }
        }
      }

      // Archive removed doctors only after all new/updated doctors and their
      // service mappings have saved successfully. This keeps the clinic's current
      // availability intact if creating the replacement doctor fails.
      for (const doctorId of deletedDoctorIds) {
        if (!isActive()) {
          return;
        }
        await deleteDoctor(clinicId, doctorId);
        if (!isActive()) {
          return;
        }
      }

      if (!isActive()) {
        return;
      }
      setIsEditing(false);
      await loadData(false);
      if (isActive()) {
        notifyClinicDoctorDetailsUpdated(clinicId);
      }
    } catch (err) {
      if (!isActive()) {
        return;
      }
      setError(
        err instanceof ApiRequestError
          ? err.apiError.message
          : err instanceof Error
            ? err.message
            : 'Failed to save doctors and services.',
      );
    } finally {
      if (isActive()) {
        setSaving(false);
      }
    }
  };

  const addDoctor = () => {
    shouldFocusDoctorNameRef.current = true;
    setTempDoctors((current) => [...current, createDoctorDraft(current.length)]);
  };

  useEffect(() => {
    handledAddDoctorRequestRef.current = 0;
    shouldFocusDoctorNameRef.current = false;
  }, [clinicId]);

  useEffect(() => {
    if (
      !isAdmin ||
      loading ||
      addDoctorRequest <= 0 ||
      handledAddDoctorRequestRef.current >= addDoctorRequest
    ) {
      return;
    }

    handledAddDoctorRequestRef.current = addDoctorRequest;
    shouldFocusDoctorNameRef.current = true;
    setDeletedDoctorIds([]);
    setError(null);
    setIsEditing(true);
    setTempDoctors((current) => {
      const base = isEditing
        ? current
        : doctors.map((doctor) => ({ ...doctor, name: stripDoctorPrefix(doctor.name) }));
      if (base.some((doctor) => doctor.id.startsWith('new-') && !doctor.name.trim())) {
        return [...base];
      }
      return [...base, createDoctorDraft(base.length)];
    });
  }, [addDoctorRequest, doctors, isAdmin, isEditing, loading]);

  useEffect(() => {
    if (!isEditing || !shouldFocusDoctorNameRef.current || !doctorNameInputRef.current) return;
    shouldFocusDoctorNameRef.current = false;
    doctorNameInputRef.current.focus();
  }, [isEditing, tempDoctors]);

  const removeDoctor = (id: string) => {
    setTempDoctors((current) => current.filter((doctor) => doctor.id !== id));
    if (!id.startsWith('new-')) {
      setDeletedDoctorIds((current) => [...current, id]);
    }
  };

  const updateDoctor = (id: string, field: keyof Doctor, value: string | number) => {
    setTempDoctors((current) =>
      current.map((doctor) => (doctor.id === id ? { ...doctor, [field]: value } : doctor)),
    );
  };

  const toggleAppointmentAvailability = async (id: string) => {
    if (!clinicId || !isActive() || availabilityMutationRef.current) {
      return;
    }

    const doctor = doctors.find((entry) => entry.id === id);
    const currentMapping = doctorServiceMappings.find(
      (mapping) => mapping.doctorId === id && mapping.serviceId === doctor?.serviceId,
    );
    if (!doctor || !currentMapping) {
      return;
    }

    const nextActive = !doctor.active;
    const mutation = Symbol(id);
    availabilityMutationRef.current = mutation;
    setTogglingDoctorId(id);
    setAvailabilityError(null);

    try {
      await patchDoctorService(clinicId, currentMapping.id, { active: nextActive });
      if (!isActive()) {
        return;
      }

      const service = services.find((entry) => entry.id === currentMapping.serviceId);
      const hasOtherActiveDoctor = doctorServiceMappings.some(
        (mapping) =>
          mapping.doctorId !== id &&
          mapping.serviceId === currentMapping.serviceId &&
          mapping.active,
      );
      const shouldBeActive = nextActive || hasOtherActiveDoctor;
      if (service && service.active !== shouldBeActive) {
        await patchService(clinicId, service.id, { active: shouldBeActive });
        if (!isActive()) {
          return;
        }
      }
      await loadData(false);
      if (isActive()) {
        notifyClinicDoctorDetailsUpdated(clinicId);
      }
    } catch (err) {
      if (!isActive()) {
        return;
      }
      setAvailabilityError({
        doctorId: id,
        message:
          err instanceof ApiRequestError
            ? err.apiError.message
            : 'Could not update appointment availability. Please try again.',
      });
      await loadData(false);
    } finally {
      if (availabilityMutationRef.current === mutation) {
        availabilityMutationRef.current = null;
        if (isActive()) {
          setTogglingDoctorId(null);
        }
      }
    }
  };

  if (!isAdmin) {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900">Doctors and services</h2>
        </div>
        <p className="text-sm text-slate-500">Only admins can manage doctors and services.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <LoadingState title="Loading doctors and services" description="Fetching from the API." />
      </div>
    );
  }

  if (error && !isEditing) {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <ErrorState title="Could not load doctors and services" description={error}>
          <button
            type="button"
            onClick={() => void loadData()}
            className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white"
          >
            Retry
          </button>
        </ErrorState>
      </div>
    );
  }

  return (
    <div
      data-testid="doctor-management-card"
      className={`doctor-management-card min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${isEditing ? 'col-span-full' : ''}`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-slate-900">Doctors and services</h2>
        {!isEditing && (
          <button
            type="button"
            onClick={handleEdit}
            disabled={Boolean(togglingDoctorId)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 disabled:cursor-wait disabled:opacity-60"
          >
            Edit
          </button>
        )}
      </div>

      {!isEditing ? (
        <div>
          <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">
            Doctors
          </h3>
          {doctors.length === 0 ? (
            <p className="text-sm text-slate-500">No doctors configured.</p>
          ) : (
            <div className="space-y-2">
              {doctors.map((doctor) => {
                const doctorName = formatDoctorName(doctor.name);
                const isToggling = togglingDoctorId === doctor.id;
                const statusId = `doctor-availability-status-${doctor.id}`;
                const errorId = `doctor-availability-error-${doctor.id}`;
                const rowError =
                  availabilityError?.doctorId === doctor.id ? availabilityError.message : null;

                return (
                  <div
                    key={doctor.id}
                    className={`doctor-summary-row grid min-w-0 items-center gap-4 border-t border-slate-200 px-2 py-4 ${
                      doctor.active ? '' : 'bg-amber-50'
                    }`}
                  >
                    <div className="doctor-summary-details min-w-0">
                      <p className="break-words font-bold text-slate-900">{doctorName}</p>
                      <p className="break-words text-sm text-slate-500">
                        {doctor.specialization || 'No qualification'}
                      </p>
                      <p className="break-words text-xs font-semibold uppercase tracking-wide text-slate-600">
                        Service: {displayServiceName(doctor.serviceKey, doctor.serviceName)}
                      </p>
                    </div>
                    <div className="doctor-summary-actions grid min-w-0 gap-3">
                      <span className="doctor-summary-fee block min-w-[7rem]">
                        <span className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                          Consultation fee
                        </span>
                        <span className="block whitespace-nowrap text-base font-bold tabular-nums text-slate-900">
                          Rs.{doctor.fee}
                        </span>
                      </span>
                      <div className="doctor-summary-availability flex min-w-0 items-center justify-between gap-3 px-3 py-2">
                        <span className="min-w-0">
                          <span className="block text-xs font-bold text-slate-700">
                            Accept appointments
                          </span>
                          <span
                            id={statusId}
                            aria-live="polite"
                            className={`block text-xs font-semibold ${
                              doctor.active ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {isToggling
                              ? doctor.active
                                ? 'Disabling…'
                                : 'Enabling…'
                              : doctor.active
                                ? 'Active'
                                : 'Disabled'}
                          </span>
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={doctor.active}
                          aria-busy={isToggling}
                          aria-label={`${doctor.active ? 'Disable' : 'Enable'} appointments for ${doctorName}`}
                          aria-describedby={`${statusId}${rowError ? ` ${errorId}` : ''}`}
                          disabled={Boolean(togglingDoctorId)}
                          onClick={() => void toggleAppointmentAvailability(doctor.id)}
                          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-wait disabled:opacity-70 ${
                            doctor.active
                              ? 'border-brand-700 bg-brand-700'
                              : 'border-slate-300 bg-slate-200'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                              doctor.active ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                    {rowError && (
                      <p
                        id={errorId}
                        role="alert"
                        className="doctor-summary-error rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
                      >
                        {rowError}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700"
            >
              {error}
            </div>
          )}

          <div>
            <div className="doctor-editor-header mb-3 flex flex-col gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
                  Doctors
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Select one predefined service for each doctor.
                </p>
              </div>
              <button
                type="button"
                onClick={addDoctor}
                className="doctor-add-button w-full shrink-0 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-bold text-brand-800 hover:bg-brand-100"
              >
                + Add doctor
              </button>
            </div>

            <div className="space-y-3">
              {tempDoctors.map((doctor) => {
                const isLegacyService =
                  doctor.serviceKey.length > 0 && !findPredefinedClinicService(doctor.serviceKey);

                return (
                  <div
                    key={doctor.id}
                    data-testid="doctor-editor-row"
                    className="doctor-editor-row grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <label className="block min-w-0">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Doctor name
                      </span>
                      <input
                        ref={
                          doctor.id.startsWith('new-') && !doctor.name.trim()
                            ? doctorNameInputRef
                            : undefined
                        }
                        type="text"
                        value={doctor.name}
                        onChange={(event) => updateDoctor(doctor.id, 'name', event.target.value)}
                        placeholder="Doctor name"
                        aria-label="Doctor name"
                        aria-describedby={`doctor-name-help-${doctor.id}`}
                        className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                      />
                      <p
                        id={`doctor-name-help-${doctor.id}`}
                        className="mt-1 text-xs text-slate-500"
                      >
                        Enter the name without the Dr. prefix. It is added automatically.
                      </p>
                    </label>
                    <label className="block min-w-0">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Qualification
                      </span>
                      <input
                        type="text"
                        value={doctor.specialization}
                        onChange={(event) =>
                          updateDoctor(doctor.id, 'specialization', event.target.value)
                        }
                        placeholder="Qualification"
                        aria-label={`Qualification for ${formatDoctorName(doctor.name, 'new doctor')}`}
                        className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                      />
                    </label>
                    <label className="doctor-service-field block min-w-0">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Service
                      </span>
                      <select
                        value={doctor.serviceKey}
                        onChange={(event) => {
                          const selected = findPredefinedClinicService(event.target.value);
                          updateDoctor(doctor.id, 'serviceKey', event.target.value);
                          if (selected) {
                            updateDoctor(doctor.id, 'serviceName', selected.service_name);
                          }
                        }}
                        aria-label={`Service for ${formatDoctorName(doctor.name, 'new doctor')}`}
                        className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                        required
                      >
                        <option value="">Select service</option>
                        {isLegacyService && (
                          <option value={doctor.serviceKey}>
                            {doctor.serviceName || doctor.serviceKey} (Current custom service)
                          </option>
                        )}
                        {PREDEFINED_CLINIC_SERVICES.map((service) => (
                          <option key={service.service_key} value={service.service_key}>
                            {service.service_name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block min-w-0">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Fee (Rs.)
                      </span>
                      <DigitsInput
                        value={doctor.fee}
                        onValueChange={(value) => updateDoctor(doctor.id, 'fee', value)}
                        placeholder="Fee"
                        aria-label={`Fee for ${formatDoctorName(doctor.name, 'new doctor')}`}
                        className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                        min={0}
                      />
                    </label>
                    <div className="flex min-w-0 items-end justify-end">
                      <RemoveIconButton
                        onClick={() => removeDoctor(doctor.id)}
                        label={`Remove ${formatDoctorName(doctor.name, 'new doctor')}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {tempDoctors.some((doctor) => doctor.name.trim() && !doctor.serviceKey) && (
              <p className="mt-2 text-xs font-semibold text-amber-700">
                Each doctor must have a selected service.
              </p>
            )}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              onClick={handleCancel}
              disabled={saving}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
