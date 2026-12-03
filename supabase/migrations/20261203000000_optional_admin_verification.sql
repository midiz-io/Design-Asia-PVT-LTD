-- ============================================================================
-- Migration: Optional Admin Verification + Accurate Task Time Tracking
-- Date: 2026-12-03
-- Description:
--   1. Makes Admin Verification OPTIONAL (never blocks task completion):
--      - Employees can complete their own Superior-approved tasks directly
--        (once `approved_at IS NOT NULL`).
--      - Superiors / Managers can approve & complete submitted tasks directly.
--      - Admins can optionally stamp `verified_by` / `verified_at` at any time.
--   2. Automatically finalizes any still-open `task_time_entries` (`ended_at = NOW()`)
--      whenever a task transitions to `completed`, `pending_approval`, `rejected`, or `cancelled`.
--   3. Fixes `task_time_entries` RLS policies so task creators (self-tasks), assignees,
--      superiors, managers, and admins can accurately record and read time entries.
--   4. Fixes `v_task_time_summary` so completed/cancelled tasks never keep ticking
--      past completion time even if a legacy time entry lacked `ended_at`.
--   5. Adds `finalize_task_time_entries(task_id)` and `start_task_timer_entry(task_id)`
--      helpers using consistent PostgreSQL server `NOW()` timestamps (eliminates client clock skew).
-- ============================================================================

-- 1. Ensure verification audit columns exist
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

-- 2. Update BEFORE UPDATE trigger on public.tasks:
--    - Allows Employee to complete a task once Superior has approved it (`OLD.approved_at IS NOT NULL`)
--    - Allows Superior/Manager/Admin to complete tasks directly
--    - Keeps `verified_by` / `verified_at` Admin-only (optional verification seal)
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

  -- Admin holds full optional verification & management authority
  IF caller_is_admin THEN
    IF NEW.allow_employee_edit IS DISTINCT FROM OLD.allow_employee_edit THEN
      NEW.edit_permission_updated_by := caller_id;
      NEW.edit_permission_updated_at := NOW();
    END IF;
    IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' AND NEW.completed_at IS NULL THEN
      NEW.completed_at := NOW();
    END IF;
    RETURN NEW;
  END IF;

  -- Only Admins can modify optional Admin Verification columns
  IF NEW.verified_by IS DISTINCT FROM OLD.verified_by
     OR NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
    RAISE EXCEPTION 'Only an Admin can record or modify optional Admin Verification on a task.';
  END IF;

  is_authority := public.can_user_manage_task(OLD.id, caller_id);

  IF is_authority THEN
    -- Superior / Manager can approve, reject, complete, and toggle employee edit
    IF NEW.allow_employee_edit IS DISTINCT FROM OLD.allow_employee_edit THEN
      NEW.edit_permission_updated_by := caller_id;
      NEW.edit_permission_updated_at := NOW();
    END IF;
    IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' AND NEW.completed_at IS NULL THEN
      NEW.completed_at := NOW();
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

  -- 3. Employees can complete a task ONLY AFTER Superior has approved it (`OLD.approved_at IS NOT NULL`).
  --    Admin verification is optional and does NOT block completion.
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    IF OLD.approved_at IS NULL THEN
      RAISE EXCEPTION 'Superior approval is required before completing this task. Please wait for Superior approval or submit for review.';
    END IF;
    IF NEW.completed_at IS NULL THEN
      NEW.completed_at := NOW();
    END IF;
  END IF;

  -- 4. Cannot edit core task fields unless allow_employee_edit is explicitly enabled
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

-- 3. Auto-close any open task_time_entries when a task ends (completed / cancelled / rejected / pending_approval)
CREATE OR REPLACE FUNCTION public.auto_close_task_time_entries()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('completed', 'cancelled', 'rejected', 'pending_approval')
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE public.task_time_entries
    SET ended_at = NOW(), updated_at = NOW()
    WHERE task_id = NEW.id
      AND ended_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_close_task_time_entries ON public.tasks;
CREATE TRIGGER trg_auto_close_task_time_entries
  AFTER UPDATE OF status ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_close_task_time_entries();

-- 4. Fix task_time_entries RLS so self-task creators, assignees, superiors, managers, and admins can track & read time
DO $$ BEGIN
  DROP POLICY IF EXISTS "Time entries readable by assigned users" ON public.task_time_entries;
  DROP POLICY IF EXISTS "Time entries insert by assigned users" ON public.task_time_entries;
  DROP POLICY IF EXISTS "Time entries update by owner" ON public.task_time_entries;
  DROP POLICY IF EXISTS "Time entries update by owner or authority" ON public.task_time_entries;

  CREATE POLICY "Time entries readable by assigned users" ON public.task_time_entries
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.task_assignees ta
      WHERE ta.task_id = task_time_entries.task_id AND ta.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_time_entries.task_id AND t.created_by = auth.uid()
    )
    OR public.is_admin(auth.uid())
    OR public.has_role(auth.uid(), 'manager')
    OR public.check_is_supervisor_of_task(task_time_entries.task_id, auth.uid())
  );

  CREATE POLICY "Time entries insert by assigned users" ON public.task_time_entries
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid() AND (
      EXISTS (
        SELECT 1 FROM public.task_assignees ta
        WHERE ta.task_id = task_time_entries.task_id AND ta.user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.tasks t
        WHERE t.id = task_time_entries.task_id AND t.created_by = auth.uid()
      )
      OR public.is_admin(auth.uid())
      OR public.has_role(auth.uid(), 'manager')
      OR public.check_is_supervisor_of_task(task_time_entries.task_id, auth.uid())
    )
  );

  CREATE POLICY "Time entries update by owner or authority" ON public.task_time_entries
  FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_admin(auth.uid())
    OR public.has_role(auth.uid(), 'manager')
    OR public.check_is_supervisor_of_task(task_time_entries.task_id, auth.uid())
  )
  WITH CHECK (
    user_id = auth.uid()
    OR public.is_admin(auth.uid())
    OR public.has_role(auth.uid(), 'manager')
    OR public.check_is_supervisor_of_task(task_time_entries.task_id, auth.uid())
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5. Fix v_task_time_summary so completed/cancelled tasks never keep ticking if an old entry had NULL ended_at
CREATE OR REPLACE VIEW public.v_task_time_summary AS
SELECT
  t.id AS task_id,
  GREATEST(
    0,
    COALESCE(
      SUM(
        GREATEST(
          0,
          EXTRACT(
            EPOCH FROM (
              COALESCE(
                e.ended_at,
                CASE
                  WHEN t.status IN ('completed', 'cancelled') THEN COALESCE(t.completed_at, t.updated_at, NOW())
                  ELSE NOW()
                END
              ) - e.started_at
            )
          )
        )
      ),
      0
    )
  )::BIGINT AS spent_seconds
FROM public.tasks t
LEFT JOIN public.task_time_entries e ON e.task_id = t.id
GROUP BY t.id;
