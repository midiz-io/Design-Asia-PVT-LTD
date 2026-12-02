-- ============================================================================
-- Migration: 3-Stage Hierarchy Workflow (Employee -> Superior Approval -> Admin Final Verification)
-- Date: 2026-12-02
-- Description:
--   1. Adds `verified_by` and `verified_at` columns to `public.tasks` to record
--      Final Admin Verification audit metadata.
--   2. Enforces at the database trigger level that NO task can transition to
--      `status = 'completed'` unless verified by an Admin (`public.is_admin(auth.uid())`).
--      - Employees submit tasks for Superior Approval (`pending_approval`).
--      - Superiors/Supervisors/Managers approve tasks (setting `approved_by` /
--        `approved_at` while keeping `status = 'pending_approval'`), forwarding
--        them to Admins for Final Verification.
--      - Only Admins can set `verified_by`, `verified_at`, and `status = 'completed'`.
-- ============================================================================

-- 1. Add Final Admin Verification audit columns on public.tasks
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_tasks_verified_by ON public.tasks(verified_by);
CREATE INDEX IF NOT EXISTS idx_tasks_pending_verification
  ON public.tasks(status, approved_at)
  WHERE status = 'pending_approval' AND approved_at IS NOT NULL;

-- 2. Update BEFORE UPDATE trigger on public.tasks to enforce Admin Final Verification
CREATE OR REPLACE FUNCTION public.enforce_task_edit_and_approval_policy()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id UUID := auth.uid();
  caller_is_admin BOOLEAN := FALSE;
  is_authority BOOLEAN := FALSE;
  spec_fields_changed BOOLEAN := FALSE;
BEGIN
  -- Allow service-role / SQL migrations where auth.uid() is NULL
  IF caller_id IS NULL THEN
    RETURN NEW;
  END IF;

  caller_is_admin := public.is_admin(caller_id);

  -- Admin holds full final verification authority
  IF caller_is_admin THEN
    IF NEW.allow_employee_edit IS DISTINCT FROM OLD.allow_employee_edit THEN
      NEW.edit_permission_updated_by := caller_id;
      NEW.edit_permission_updated_at := NOW();
    END IF;

    IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
      IF NEW.verified_by IS NULL THEN
        NEW.verified_by := caller_id;
      END IF;
      IF NEW.verified_at IS NULL THEN
        NEW.verified_at := NOW();
      END IF;
      IF NEW.completed_at IS NULL THEN
        NEW.completed_at := NOW();
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- STRICT RULE: Non-admin users (Employees, Supervisors, Managers) can NEVER mark a task as completed
  -- or modify Final Admin Verification columns. Completion requires Final Admin Verification.
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'Final Admin Verification is required before any task can be marked as completed.';
  END IF;

  IF NEW.verified_by IS DISTINCT FROM OLD.verified_by
     OR NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
    RAISE EXCEPTION 'Only an Admin can record or modify Final Verification on a task.';
  END IF;

  is_authority := public.can_user_manage_task(OLD.id, caller_id);

  IF is_authority THEN
    -- Superior / Manager can approve (forwarding to Admin verification), reject, or toggle employee edit
    IF NEW.allow_employee_edit IS DISTINCT FROM OLD.allow_employee_edit THEN
      NEW.edit_permission_updated_by := caller_id;
      NEW.edit_permission_updated_at := NOW();
    END IF;
    RETURN NEW;
  END IF;

  -- Non-authority (Employee) checks:

  -- 1. Cannot toggle allow_employee_edit or audit columns
  IF NEW.allow_employee_edit IS DISTINCT FROM OLD.allow_employee_edit
     OR NEW.edit_permission_updated_by IS DISTINCT FROM OLD.edit_permission_updated_by
     OR NEW.edit_permission_updated_at IS DISTINCT FROM OLD.edit_permission_updated_at THEN
    RAISE EXCEPTION 'Only an Admin or your assigned Superior can change task edit permissions.';
  END IF;

  -- 2. Cannot approve or reject tasks directly
  IF NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
     OR NEW.rejected_by IS DISTINCT FROM OLD.rejected_by
     OR NEW.rejected_at IS DISTINCT FROM OLD.rejected_at
     OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason THEN
    RAISE EXCEPTION 'Superior authorization is required to approve or reject tasks.';
  END IF;

  -- 3. Cannot edit core task fields unless allow_employee_edit is explicitly enabled
  IF COALESCE(OLD.allow_employee_edit, FALSE) = FALSE THEN
    spec_fields_changed := (
      NEW.title IS DISTINCT FROM OLD.title
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.priority IS DISTINCT FROM OLD.priority
      OR NEW.due_date IS DISTINCT FROM OLD.due_date
      OR NEW.location_required IS DISTINCT FROM OLD.location_required
      OR NEW.requires_proof IS DISTINCT FROM OLD.requires_proof
      OR NEW.geofence_id IS DISTINCT FROM OLD.geofence_id
      OR NEW.job_id IS DISTINCT FROM OLD.job_id
      OR NEW.task_identification_code IS DISTINCT FROM OLD.task_identification_code
      OR NEW.estimated_hours IS DISTINCT FROM OLD.estimated_hours
    );

    IF spec_fields_changed THEN
      RAISE EXCEPTION 'Task editing is disabled by default. Please request your Superior or Admin to enable editing for this task.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_task_edit_and_approval_policy ON public.tasks;
CREATE TRIGGER trg_enforce_task_edit_and_approval_policy
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_task_edit_and_approval_policy();
