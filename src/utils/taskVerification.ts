import { supabase } from '@/integrations/supabase/client';
import {
  buildAdminVerificationLink,
  buildTaskLink,
  sendAdminFinalVerificationNotification,
  sendTaskVerifiedCompletedNotification,
} from '@/utils/whatsapp';

export interface VerificationProfile {
  id: string;
  full_name: string;
  email: string;
  phone?: string | null;
}

export interface VerifiableTaskInfo {
  id: string;
  title: string;
  description?: string | null;
  status?: string | null;
  priority?: string | null;
  created_at?: string | null;
  due_date?: string | null;
  estimated_hours?: number | null;
  task_identification_code?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
  completed_at?: string | null;
}

/**
 * True when Superior has approved a task (`approved_at` is set).
 * Once Superior-approved, the employee can work on & complete their task directly.
 */
export const isSuperiorApproved = (
  task?: { approved_at?: string | null } | null,
): boolean => Boolean(task && task.approved_at);

/**
 * True when Admin has recorded an optional Admin Verification stamp on the task.
 */
export const isAdminVerified = (
  task?: { verified_at?: string | null } | null,
): boolean => Boolean(task && task.verified_at);

/**
 * True when an employee submitted a task for Superior approval and no Superior has approved it yet.
 */
export const isPendingSuperiorReview = (
  task?: { status?: string | null; approved_at?: string | null } | null,
): boolean => Boolean(task && task.status === 'pending_approval' && !task.approved_at);

/**
 * Legacy helper: True if a task was left in `pending_approval` with `approved_at` set
 * or is approved/completed without an optional Admin verification seal yet.
 */
export const isAwaitingOptionalAdminVerify = (
  task?: { status?: string | null; approved_at?: string | null; verified_at?: string | null } | null,
): boolean =>
  Boolean(
    task &&
      !task.verified_at &&
      task.status !== 'cancelled' &&
      (task.approved_at || task.status === 'completed'),
  );

export const formatAuditTimestamp = (isoString?: string | null): string => {
  if (!isoString) return '—';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString;
  return dt.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

/**
 * Format an exact duration in seconds into clear human-readable text (never rounds minutes/seconds down to `0h`).
 */
export const formatActualDuration = (totalSeconds?: number | null): string => {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  if (safe === 0) return '0s';
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h ${minutes}m` : `${days}d ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m ${seconds}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
};

/**
 * Format seconds as HH:MM:SS stopwatch readout.
 */
export const formatDurationClock = (totalSeconds?: number | null): string => {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')}`;
};

/**
 * Close any open (ended_at IS NULL) task_time_entries rows for a task using consistent timestamps
 * so completing or ending a task never leaves a timer ticking past the end moment.
 */
export const finalizeOpenTimeEntriesForTask = async (taskId: string) => {
  try {
    const { data: openRows } = await (supabase as any)
      .from('task_time_entries')
      .select('id, started_at')
      .eq('task_id', taskId)
      .is('ended_at', null);

    if (!Array.isArray(openRows) || openRows.length === 0) return;

    const nowMs = Date.now();
    await Promise.all(
      openRows.map((row: { id: string; started_at: string }) => {
        const startMs = new Date(row.started_at).getTime();
        const safeEndIso = new Date(Number.isNaN(startMs) ? nowMs : Math.max(nowMs, startMs)).toISOString();
        return (supabase as any)
          .from('task_time_entries')
          .update({ ended_at: safeEndIso })
          .eq('id', row.id)
          .is('ended_at', null);
      }),
    );
  } catch (err) {
    console.warn('Could not finalize open time entries for task:', err);
  }
};

/**
 * Fetch all active Admin user profiles directly from Supabase.
 */
export const fetchAllAdminProfiles = async (): Promise<VerificationProfile[]> => {
  const { data: roleRows, error: roleError } = await supabase
    .from('user_roles')
    .select('user_id')
    .eq('role', 'admin');

  if (roleError || !roleRows || roleRows.length === 0) {
    return [];
  }

  const adminIds = Array.from(new Set(roleRows.map((r) => r.user_id).filter(Boolean)));
  if (adminIds.length === 0) return [];

  const { data: profiles, error: profileError } = await supabase
    .from('profiles')
    .select('id, full_name, email, phone')
    .in('id', adminIds);

  if (profileError || !profiles) return [];
  return profiles as VerificationProfile[];
};

const isMissingVerifiedColumnError = (err: any): boolean => {
  const msg = String(err?.message || err?.details || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    (code === '42703' || code === 'PGRST204' || msg.includes('schema cache') || msg.includes('does not exist')) &&
    (msg.includes('verified_by') || msg.includes('verified_at'))
  );
};

/**
 * Records an OPTIONAL Admin Verification seal on a task (and optionally marks it Completed if not already completed).
 * Gracefully falls back if the `verified_by` / `verified_at` migration has not been executed yet.
 */
export const applyOptionalAdminVerificationUpdate = async ({
  taskId,
  adminId,
  nowIso,
  markCompleted = true,
  existingStatus,
  existingApprovedBy,
  existingApprovedAt,
  existingCompletedAt,
}: {
  taskId: string;
  adminId: string;
  nowIso: string;
  markCompleted?: boolean;
  existingStatus?: string | null;
  existingApprovedBy?: string | null;
  existingApprovedAt?: string | null;
  existingCompletedAt?: string | null;
}) => {
  const shouldComplete = markCompleted || existingStatus === 'completed';
  const basePayload: Record<string, any> = {
    approved_by: existingApprovedBy || adminId,
    approved_at: existingApprovedAt || nowIso,
    rejected_by: null,
    rejected_at: null,
    rejection_reason: null,
  };

  if (shouldComplete) {
    basePayload.status = 'completed';
    basePayload.completed_at = existingCompletedAt || nowIso;
  }

  const { error } = await supabase
    .from('tasks')
    .update({
      ...basePayload,
      verified_by: adminId,
      verified_at: nowIso,
    } as any)
    .eq('id', taskId);

  if (!error) return;

  if (isMissingVerifiedColumnError(error)) {
    const { error: fallbackError } = await supabase
      .from('tasks')
      .update(basePayload)
      .eq('id', taskId);
    if (fallbackError) throw fallbackError;
    return;
  }

  throw error;
};

/**
 * Backwards-compatible alias for Admin verification + completion.
 */
export const applyFinalAdminVerificationUpdate = applyOptionalAdminVerificationUpdate;

/**
 * Clears approval/verification columns cleanly when a task is rejected or returned for revision.
 */
export const applyTaskRejectionUpdate = async ({
  taskId,
  nextStatus,
  rejectedBy,
  nowIso,
  reason,
  clearProofPhoto,
}: {
  taskId: string;
  nextStatus: 'in_progress' | 'rejected';
  rejectedBy: string;
  nowIso: string;
  reason: string;
  clearProofPhoto?: boolean;
}) => {
  const basePayload: Record<string, any> = {
    status: nextStatus,
    approved_by: null,
    approved_at: null,
    rejected_by: rejectedBy,
    rejected_at: nowIso,
    rejection_reason: reason,
    completed_at: null,
  };
  if (clearProofPhoto) {
    basePayload.proof_photo_url = null;
  }

  const { error } = await supabase
    .from('tasks')
    .update({
      ...basePayload,
      verified_by: null,
      verified_at: null,
    } as any)
    .eq('id', taskId);

  if (!error) return;

  if (isMissingVerifiedColumnError(error)) {
    const { error: fallbackError } = await supabase
      .from('tasks')
      .update(basePayload)
      .eq('id', taskId);
    if (fallbackError) throw fallbackError;
    return;
  }

  throw error;
};

/**
 * Immediately notify ALL Admin users via In-App Notification + WhatsApp (with Superior Name,
 * exact Approval Timestamp, and Direct Deep Link) once a Superior approves a task.
 * Admin Verification is OPTIONAL and does not block completion.
 */
export const notifyAdminsForFinalVerification = async ({
  task,
  superiorId,
  superiorName,
  approvedAt,
  employeeNames,
  fallbackAdmins,
}: {
  task: VerifiableTaskInfo;
  superiorId?: string | null;
  superiorName: string;
  approvedAt: string;
  employeeNames: string[];
  fallbackAdmins?: VerificationProfile[];
}): Promise<{ notifiedCount: number; whatsappSentCount: number }> => {
  let admins = await fetchAllAdminProfiles();
  if (admins.length === 0 && fallbackAdmins && fallbackAdmins.length > 0) {
    admins = fallbackAdmins;
  }

  const targetAdmins = admins.filter((a) => a.id && a.id !== superiorId);
  if (targetAdmins.length === 0) {
    return { notifiedCount: 0, whatsappSentCount: 0 };
  }

  const formattedTime = formatAuditTimestamp(approvedAt);
  const deepLink = buildAdminVerificationLink(task.id, task.task_identification_code);

  // 1. In-app notification for every Admin (informational + optional verification link)
  try {
    await supabase.from('notifications').insert(
      targetAdmins.map((admin) => ({
        user_id: admin.id,
        type: 'info',
        title: 'Superior Approved — Optional Admin Verification',
        message: `Superior ${superiorName} approved "${task.title}" at ${formattedTime}. Employee can proceed to complete; Admin verification is optional.`,
        action_url: `/tasks?taskId=${task.id}&review=admin_verify`,
        action_label: 'View / Verify (Optional)',
      })),
    );
  } catch (err) {
    console.warn('Could not insert admin verification in-app notifications:', err);
  }

  // 2. WhatsApp notification to every Admin with a phone number
  let whatsappSentCount = 0;
  for (const admin of targetAdmins) {
    if (admin.phone) {
      try {
        const sent = await sendAdminFinalVerificationNotification({
          adminName: admin.full_name,
          adminPhone: admin.phone,
          superiorName,
          approvedAt,
          employeeNames,
          taskId: task.id,
          taskCode: task.task_identification_code,
          taskTitle: task.title,
          taskDescription: task.description,
          priority: task.priority || 'medium',
          createdAt: task.created_at,
          dueDate: task.due_date,
          estimatedHours: task.estimated_hours,
          taskLink: deepLink,
        });
        if (sent) whatsappSentCount += 1;
      } catch (err) {
        console.error(`Failed to send Admin verification WhatsApp to ${admin.full_name}:`, err);
      }
    }
  }

  return { notifiedCount: targetAdmins.length, whatsappSentCount };
};

/**
 * Notify the Superior (who approved) and assigned Employee(s) once Admin records optional verification.
 */
export const notifyStakeholdersTaskVerified = async ({
  task,
  adminId,
  adminName,
  verifiedAt,
  superiorName,
  recipientIds,
}: {
  task: VerifiableTaskInfo;
  adminId?: string | null;
  adminName: string;
  verifiedAt: string;
  superiorName?: string | null;
  recipientIds: string[];
}) => {
  const uniqueRecipientIds = Array.from(
    new Set(recipientIds.filter((uid) => Boolean(uid) && uid !== adminId)),
  );
  if (uniqueRecipientIds.length === 0) return;

  const formattedTime = formatAuditTimestamp(verifiedAt);
  const taskLink = buildTaskLink(task.id, task.task_identification_code);

  // 1. In-app notification
  try {
    await supabase.from('notifications').insert(
      uniqueRecipientIds.map((uid) => ({
        user_id: uid,
        type: 'success',
        title: 'Task Admin Verified',
        message: `Admin ${adminName} verified "${task.title}" at ${formattedTime}.`,
        action_url: `/tasks?taskId=${task.id}`,
        action_label: 'View Task',
      })),
    );
  } catch (err) {
    console.warn('Could not insert task-verified notifications:', err);
  }

  // 2. WhatsApp notification to stakeholders with phone numbers
  try {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, full_name, phone')
      .in('id', uniqueRecipientIds);

    for (const p of (profiles || []) as Array<{ id: string; full_name: string; phone: string | null }>) {
      if (p.phone) {
        try {
          await sendTaskVerifiedCompletedNotification({
            recipientName: p.full_name,
            recipientPhone: p.phone,
            adminName,
            verifiedAt,
            superiorName,
            taskId: task.id,
            taskCode: task.task_identification_code,
            taskTitle: task.title,
            taskLink,
          });
        } catch (err) {
          console.error(`Failed to send verified-complete WhatsApp to ${p.full_name}:`, err);
        }
      }
    }
  } catch (err) {
    console.warn('Could not fetch recipient profiles for task-verified WhatsApp:', err);
  }
};
