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
}

/**
 * True when Superior has approved a task and it is now waiting exclusively
 * for Final Admin Verification before it can be marked Completed.
 */
export const isAwaitingAdminVerification = (
  task?: { status?: string | null; approved_at?: string | null } | null,
): boolean => Boolean(task && task.status === 'pending_approval' && task.approved_at);

/**
 * True when an employee submitted a task for Superior approval and no Superior has approved it yet.
 */
export const isPendingSuperiorReview = (
  task?: { status?: string | null; approved_at?: string | null } | null,
): boolean => Boolean(task && task.status === 'pending_approval' && !task.approved_at);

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
 * Performs the database update for Final Admin Verification (the ONLY step that marks a task Completed).
 * Gracefully falls back if the `verified_by` / `verified_at` migration has not been executed yet.
 */
export const applyFinalAdminVerificationUpdate = async ({
  taskId,
  adminId,
  nowIso,
  existingApprovedBy,
  existingApprovedAt,
}: {
  taskId: string;
  adminId: string;
  nowIso: string;
  existingApprovedBy?: string | null;
  existingApprovedAt?: string | null;
}) => {
  const basePayload = {
    status: 'completed' as const,
    approved_by: existingApprovedBy || adminId,
    approved_at: existingApprovedAt || nowIso,
    completed_at: nowIso,
    rejected_by: null,
    rejected_at: null,
    rejection_reason: null,
  };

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
 * Clears verification columns cleanly when a task is rejected or returned for revision.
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

  // 1. In-app notification for every Admin
  try {
    await supabase.from('notifications').insert(
      targetAdmins.map((admin) => ({
        user_id: admin.id,
        type: 'warning',
        title: 'Final Admin Verification Required',
        message: `Superior ${superiorName} approved "${task.title}" at ${formattedTime}. Please verify this task to complete the workflow.`,
        action_url: `/tasks?taskId=${task.id}&review=admin_verify`,
        action_label: 'Verify Task',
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
 * Notify the Superior (who approved) and assigned Employee(s) once Admin completes Final Verification.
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
        title: 'Task Finally Verified & Completed',
        message: `Admin ${adminName} verified "${task.title}" at ${formattedTime}. The task is now successfully completed.`,
        action_url: `/tasks?taskId=${task.id}`,
        action_label: 'View Completed Task',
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
