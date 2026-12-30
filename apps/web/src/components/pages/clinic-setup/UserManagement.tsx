'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { DeleteUserLoginModal } from '@/components/pages/clinic-setup/DeleteUserLoginModal';
import {
  UserCredentialModal,
  type EditableClinicLogin,
} from '@/components/pages/clinic-setup/UserCredentialModal';
import { RemovalConfirmation } from '@/components/ui/RemovalConfirmation';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { ApiRequestError } from '@/lib/api/client';
import { fetchDoctors, type DoctorApiRow } from '@/lib/api/clinic-clinical';
import {
  createClinicUserLogin,
  deleteClinicUserLogin,
  disableClinicUser,
  enableClinicUser,
  fetchClinicUsers,
  updateClinicUserLogin,
  type ClinicUserRow,
  type CreateClinicUserLoginPayload,
  type UpdateClinicUserLoginPayload,
} from '@/lib/api/clinic-users';
import { ClinicSetupSnapshotContext } from './ClinicSetupSnapshotContext';
import { isAbortError, useAbortableLoad } from './useAbortableLoad';
import { CLINIC_DOCTOR_DETAILS_UPDATED_EVENT } from './clinicSetupEvents';

type ClinicUser = {
  id: string;
  userId: string;
  name: string;
  email: string;
  notificationPhone: string | null;
  username: string | null;
  role: 'admin' | 'doctor';
  doctorId: string | null;
  doctorQualification: string | null;
  doctorServiceName: string | null;
  membershipActive: boolean;
  accountActive: boolean;
};

type CredentialModalState = { kind: 'create' } | { kind: 'edit'; user: EditableClinicLogin } | null;

function mapUser(row: ClinicUserRow): ClinicUser {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.user.name ?? 'Clinic user',
    email: row.user.email ?? '',
    notificationPhone: row.notification_phone,
    username: row.user.username ?? null,
    role: row.role === 'doctor' ? 'doctor' : 'admin',
    doctorId: row.doctor_id,
    doctorQualification: row.doctor?.qualification ?? null,
    doctorServiceName: row.doctor?.service_name ?? null,
    membershipActive: row.active,
    accountActive: row.user.active,
  };
}

function apiMessage(error: unknown, fallback: string): string {
  return error instanceof ApiRequestError
    ? error.apiError.message
    : error instanceof Error
      ? error.message
      : fallback;
}

function clinicContextChangedError(): Error {
  const error = new Error('Clinic context changed.');
  error.name = 'AbortError';
  return error;
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || 'U'
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="m4 20 4.2-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z" />
      <path d="m13.8 7.2 3 3" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5m4-5v5" />
    </svg>
  );
}

export function UserManagement() {
  const { effectiveRole, me } = useAuth();
  const clinicId = useActiveClinicId();
  const isAdmin = effectiveRole === 'admin';
  const readSetupSnapshot = useContext(ClinicSetupSnapshotContext);
  const currentUserId = me?.user.id ?? null;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<ClinicUser[]>([]);
  const [doctorLoginLimit, setDoctorLoginLimit] = useState<number | null>(null);
  const [clinicLoginNumber, setClinicLoginNumber] = useState<string | null>(null);
  const [doctors, setDoctors] = useState<DoctorApiRow[]>([]);
  const [credentialModal, setCredentialModal] = useState<CredentialModalState>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClinicUser | null>(null);
  const [pauseTarget, setPauseTarget] = useState<ClinicUser | null>(null);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [preparingCreate, setPreparingCreate] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const closeCredentialModal = useCallback(() => setCredentialModal(null), []);
  const closeDeleteModal = useCallback(() => setDeleteTarget(null), []);
  const { beginLoad, cancelLoad, isActive } = useAbortableLoad(JSON.stringify([clinicId, isAdmin]));

  const loadData = useCallback(
    async (showLoading = true, initialDoctors?: readonly DoctorApiRow[]): Promise<boolean> => {
      const request = beginLoad();
      if (!request) {
        return false;
      }
      if (!isAdmin || !clinicId) {
        if (request.isCurrent()) {
          setUsers([]);
          setDoctorLoginLimit(null);
          setClinicLoginNumber(null);
          setDoctors([]);
          setLoading(false);
        }
        return false;
      }

      if (showLoading) {
        setLoading(true);
        setError(null);
      }

      try {
        const [userData, doctorData] = await Promise.all([
          fetchClinicUsers(clinicId, request.signal),
          initialDoctors ?? fetchDoctors(clinicId, request.signal),
        ]);
        if (!request.isCurrent()) return false;
        setUsers(userData.users.map(mapUser));
        setDoctorLoginLimit(userData.doctor_login_limit ?? null);
        setClinicLoginNumber(
          userData.clinic_login_number === null || userData.clinic_login_number === undefined
            ? null
            : String(userData.clinic_login_number),
        );
        setDoctors([...doctorData]);
        return true;
      } catch (loadError) {
        if (!request.isCurrent() || isAbortError(loadError)) return false;
        const message = apiMessage(loadError, 'Failed to load clinic users.');
        if (showLoading) setError(message);
        else setActionError(message);
        return false;
      } finally {
        if (showLoading && request.isCurrent()) setLoading(false);
      }
    },
    [beginLoad, clinicId, isAdmin],
  );

  useEffect(() => {
    setCredentialModal(null);
    setDeleteTarget(null);
    setPauseTarget(null);
    setUpdatingUserId(null);
    setPreparingCreate(false);
    setActionError(null);
    setError(null);
    void loadData(true, readSetupSnapshot()?.doctors);
    return cancelLoad;
  }, [cancelLoad, loadData, readSetupSnapshot]);

  useEffect(() => {
    const refreshDoctorDetails = (event: Event) => {
      const detail = (event as CustomEvent<{ clinicId?: string }>).detail;
      if (detail?.clinicId === clinicId) {
        void loadData(false);
      }
    };

    window.addEventListener(CLINIC_DOCTOR_DETAILS_UPDATED_EVENT, refreshDoctorDetails);
    return () => {
      window.removeEventListener(CLINIC_DOCTOR_DETAILS_UPDATED_EVENT, refreshDoctorDetails);
    };
  }, [clinicId, loadData]);

  const sortedUsers = useMemo(
    () =>
      [...users].sort((left, right) => {
        if (left.role !== right.role) return left.role === 'admin' ? -1 : 1;
        if (left.membershipActive !== right.membershipActive) return left.membershipActive ? -1 : 1;
        return left.name.localeCompare(right.name);
      }),
    [users],
  );

  const availableDoctors = useMemo(() => {
    const linkedDoctorIds = new Set(
      users
        .map((user) => user.doctorId)
        .filter((doctorId): doctorId is string => Boolean(doctorId)),
    );
    return doctors.filter(
      (doctor) => doctor.active && !doctor.user_id && !linkedDoctorIds.has(doctor.id),
    );
  }, [doctors, users]);
  const activeAdminCount = useMemo(
    () =>
      users.filter((user) => user.role === 'admin' && user.membershipActive && user.accountActive)
        .length,
    [users],
  );
  const activeCount = useMemo(
    () => users.filter((user) => user.membershipActive && user.accountActive).length,
    [users],
  );
  const userManagementBusy = preparingCreate || updatingUserId !== null;
  const doctorLogins = users.filter((user) => user.role === 'doctor').length;
  const doctorLimitReached = doctorLoginLimit !== null && doctorLogins >= doctorLoginLimit;

  const refreshAfterMutation = async () => {
    if (!isActive()) {
      return;
    }
    setActionError(null);
    await loadData(false);
  };

  const handleOpenCreate = async () => {
    if (!clinicLoginNumber || preparingCreate || updatingUserId || !isActive()) return;

    setActionError(null);
    setPreparingCreate(true);
    try {
      const refreshed = await loadData(false);
      if (refreshed && isActive()) {
        setCredentialModal({ kind: 'create' });
      }
    } finally {
      if (isActive()) {
        setPreparingCreate(false);
      }
    }
  };

  const handleCreate = async (payload: CreateClinicUserLoginPayload) => {
    if (!clinicId) throw new Error('Clinic context is unavailable.');
    if (!isActive()) throw clinicContextChangedError();
    try {
      const result = await createClinicUserLogin(clinicId, payload);
      if (!isActive()) throw clinicContextChangedError();
      await refreshAfterMutation();
      if (!isActive()) throw clinicContextChangedError();
      return { username: result.user.username ?? '' };
    } catch (createError) {
      if (!isActive() || isAbortError(createError)) throw clinicContextChangedError();
      throw new Error(apiMessage(createError, 'The login could not be created.'));
    }
  };

  const handleUpdate = async (clinicUserId: string, payload: UpdateClinicUserLoginPayload) => {
    if (!clinicId) throw new Error('Clinic context is unavailable.');
    if (!isActive()) throw clinicContextChangedError();
    try {
      const result = await updateClinicUserLogin(clinicId, clinicUserId, payload);
      if (!isActive()) throw clinicContextChangedError();
      await refreshAfterMutation();
      if (!isActive()) throw clinicContextChangedError();
      return { username: result.user.username ?? '' };
    } catch (updateError) {
      if (!isActive() || isAbortError(updateError)) throw clinicContextChangedError();
      throw new Error(apiMessage(updateError, 'The credentials could not be updated.'));
    }
  };

  const handleDelete = async (user: ClinicUser) => {
    if (!clinicId) throw new Error('Clinic context is unavailable.');
    if (!isActive()) throw clinicContextChangedError();
    try {
      await deleteClinicUserLogin(clinicId, user.id);
      if (!isActive()) throw clinicContextChangedError();
      await refreshAfterMutation();
      if (!isActive()) throw clinicContextChangedError();
    } catch (deleteError) {
      if (!isActive() || isAbortError(deleteError)) throw clinicContextChangedError();
      throw new Error(apiMessage(deleteError, 'The login could not be deleted.'));
    }
  };

  const updateUserAccess = async (userId: string, active: boolean) => {
    if (!clinicId || preparingCreate || updatingUserId || !isActive()) return;
    setUpdatingUserId(userId);
    setActionError(null);
    try {
      const updateAccess = active ? enableClinicUser : disableClinicUser;
      await updateAccess(clinicId, userId);
      if (!isActive()) return;
      await refreshAfterMutation();
      if (!active && isActive()) setPauseTarget(null);
    } catch (toggleError) {
      if (isActive()) {
        setActionError(apiMessage(toggleError, 'Failed to update clinic access.'));
      }
    } finally {
      if (isActive()) {
        setUpdatingUserId(null);
      }
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">User management</h2>
        <p className="mt-2 text-sm text-slate-500">Only clinic administrators can manage logins.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <LoadingState title="Loading logins" description="Fetching secure clinic access." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <ErrorState title="Could not load logins" description={error} />
      </div>
    );
  }

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white font-sans shadow-sm">
      <div className="border-b border-slate-100 bg-gradient-to-br from-white via-white to-brand-50/60 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">User management</h2>
            <p className="mt-1 max-w-lg text-sm leading-5 text-slate-500">
              Create and manage secure logins for doctors and clinic administrators.
            </p>
            {doctorLoginLimit !== null && (
              <p className="mt-1 text-sm font-semibold text-slate-600">
                {doctorLogins} of {doctorLoginLimit} doctor logins used
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleOpenCreate()}
            disabled={!clinicLoginNumber || userManagementBusy}
            aria-busy={preparingCreate}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-brand-700/20 transition hover:-translate-y-0.5 hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
          >
            <span className="h-4 w-4">
              <PlusIcon />
            </span>
            {preparingCreate ? 'Refreshing…' : 'Add login'}
          </button>
        </div>

        <div className="mt-5 grid grid-cols-3 divide-x divide-slate-200 border-t border-slate-200 pt-3">
          <div className="px-2 py-1 first:pl-0 sm:px-3">
            <p className="text-lg font-bold text-slate-900">{users.length}</p>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Logins</p>
          </div>
          <div className="px-2 py-1 first:pl-0 sm:px-3">
            <p className="text-lg font-bold text-emerald-700">{activeCount}</p>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Active</p>
          </div>
          <div className="px-2 py-1 first:pl-0 sm:px-3">
            <p className="text-lg font-bold text-brand-700">#{clinicLoginNumber ?? '—'}</p>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Clinic ID
            </p>
          </div>
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {actionError && !pauseTarget ? (
          <div
            role="alert"
            className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-xs font-bold uppercase tracking-wide"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        <div className="space-y-3">
          {sortedUsers.map((user) => {
            const isCurrentUser = user.userId === currentUserId;
            const isLastActiveAdmin =
              user.role === 'admin' &&
              user.membershipActive &&
              user.accountActive &&
              activeAdminCount <= 1;
            const protectsAccess = isCurrentUser || isLastActiveAdmin;
            const active = user.membershipActive && user.accountActive;

            return (
              <article
                key={user.id}
                className="border-t border-slate-200 py-4"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div
                    className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-sm font-bold ${user.role === 'doctor' ? 'bg-brand-100 text-brand-800' : 'bg-indigo-100 text-indigo-800'}`}
                  >
                    {initials(user.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {user.role === 'doctor' ? formatDoctorName(user.name) : user.name}
                      </p>
                      {isCurrentUser ? (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                          You
                        </span>
                      ) : null}
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ${active ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-slate-100 text-slate-500 ring-1 ring-slate-200'}`}
                      >
                        {active
                          ? 'Active'
                          : user.accountActive
                            ? 'Access paused'
                            : 'Account disabled'}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-sm font-semibold text-brand-700">
                      {user.username ?? 'Username not configured'}
                    </p>
                    <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {user.role === 'admin' ? 'Clinic admin' : 'Doctor login'}
                      {user.email ? ` · ${user.email}` : ''}
                    </p>
                    {user.role === 'doctor' ? (
                      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                        <div className="flex min-w-0 items-baseline gap-1.5">
                          <dt className="font-semibold text-slate-500">Qualification</dt>
                          <dd className="truncate text-slate-700">
                            {user.doctorQualification?.trim() || 'Not specified'}
                          </dd>
                        </div>
                        <div className="flex min-w-0 items-baseline gap-1.5">
                          <dt className="font-semibold text-slate-500">Service</dt>
                          <dd className="truncate text-slate-700">
                            {user.doctorServiceName?.trim() || 'Not assigned'}
                          </dd>
                        </div>
                      </dl>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    aria-label={`Edit credentials for ${user.username ?? (user.role === 'doctor' ? formatDoctorName(user.name) : user.name)}`}
                    disabled={userManagementBusy}
                    onClick={() =>
                      setCredentialModal({
                        kind: 'edit',
                        user: {
                          id: user.id,
                          name: user.name,
                          username: user.username ?? '',
                          role: user.role,
                          doctorId: user.doctorId,
                          phone: user.notificationPhone,
                        },
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <span className="h-3.5 w-3.5">
                      <EditIcon />
                    </span>
                    Edit credentials
                  </button>
                  <button
                    type="button"
                    aria-label={`${user.membershipActive ? 'Pause' : 'Restore'} access for ${user.username ?? (user.role === 'doctor' ? formatDoctorName(user.name) : user.name)}`}
                    aria-haspopup={user.membershipActive ? 'dialog' : undefined}
                    onClick={() => {
                      if (user.membershipActive) {
                        setActionError(null);
                        setPauseTarget(user);
                      } else {
                        void updateUserAccess(user.id, true);
                      }
                    }}
                    disabled={
                      userManagementBusy ||
                      (user.membershipActive && protectsAccess) ||
                      (!user.membershipActive && !user.accountActive)
                    }
                    title={
                      protectsAccess && user.membershipActive
                        ? isCurrentUser
                          ? 'You cannot disable your own login.'
                          : 'At least one active clinic admin is required.'
                        : !user.membershipActive && !user.accountActive
                          ? 'This account is disabled at platform level.'
                          : undefined
                    }
                    className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${user.membershipActive ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100' : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}
                  >
                    {updatingUserId === user.id
                      ? 'Updating…'
                      : user.membershipActive
                        ? 'Pause access'
                        : 'Restore access'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete login for ${user.username ?? (user.role === 'doctor' ? formatDoctorName(user.name) : user.name)}`}
                    onClick={() => setDeleteTarget(user)}
                    disabled={protectsAccess || userManagementBusy}
                    title={
                      protectsAccess
                        ? isCurrentUser
                          ? 'You cannot delete your own login.'
                          : 'At least one active clinic admin is required.'
                        : undefined
                    }
                    className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span className="h-3.5 w-3.5">
                      <TrashIcon />
                    </span>
                    Delete login
                  </button>
                </div>
              </article>
            );
          })}

          {sortedUsers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
              <p className="text-sm font-bold text-slate-800">No clinic logins yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Add a doctor or clinic-admin login to get started.
              </p>
            </div>
          ) : null}
        </div>
      </div>

      {credentialModal && clinicLoginNumber ? (
        <UserCredentialModal
          clinicLoginNumber={clinicLoginNumber}
          doctors={availableDoctors}
          doctorLimitReached={doctorLimitReached}
          editingUser={credentialModal.kind === 'edit' ? credentialModal.user : null}
          onClose={closeCredentialModal}
          onCreate={handleCreate}
          onUpdate={handleUpdate}
        />
      ) : null}

      {deleteTarget ? (
        <DeleteUserLoginModal
          name={deleteTarget.name}
          username={deleteTarget.username ?? 'unconfigured login'}
          role={deleteTarget.role}
          onClose={closeDeleteModal}
          onConfirm={() => handleDelete(deleteTarget)}
        />
      ) : null}

      {pauseTarget ? (
        <RemovalConfirmation
          action="pause"
          title="Pause access?"
          description={`${pauseTarget.username ?? pauseTarget.name} will lose access to this clinic’s portal until you restore it.`}
          label="Pause access"
          cancelLabel="Cancel"
          busyLabel="Pausing…"
          busy={updatingUserId === pauseTarget.id}
          error={actionError}
          onClose={() => {
            setPauseTarget(null);
            setActionError(null);
          }}
          onConfirm={() => void updateUserAccess(pauseTarget.id, false)}
        />
      ) : null}
    </section>
  );
}
