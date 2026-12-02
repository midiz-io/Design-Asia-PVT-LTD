-- ============================================================================
-- Migration: Superior Authorization Policy, Task Edit Control & Report Logging
-- Date: 2026-12-01
-- Description:
--   1. Adds task-level `allow_employee_edit` (default FALSE) controlled only by
--      Admin or the employee's assigned Superior.
--   2. Enforces Superior Authorization policy for all Employee roles:
--      - Employees require an assigned Superior in `supervisor_employees`.
--      - Employee task completions route through `pending_approval` and can
--        only be approved/rejected by their assigned Superior, Manager, or Admin.
--      - Task extension requests can be viewed and approved/rejected by the
--        assigned Superior as well as Managers and Admins.
--   3. Adds SECURITY DEFINER helper RPCs for assigning supervisors during user
--      creation/editing and toggling task edit access.
--   4. Adds `report_email_logs` table for tracking emailed PDF reports.
-- ============================================================================

-- 1. Add employee task edit control columns to public.tasks
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS allow_employee_edit BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS edit_permission_updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS edit_permission_updated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_tasks_allow_employee_edit ON public.tasks(allow_employee_edit);

-- 2. Add reviewer tracking to public.task_extension_requests
ALTER TABLE public.task_extension_requests
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

-- 3. Security-definer helper functions (avoid RLS infinite recursion)

CREATE OR REPLACE FUNCTION public.is_superior_of_user(_superior_id UUID, _employee_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _superior_id IS NULL OR _employee_id IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.supervisor_employees
    WHERE supervisor_id = _superior_id
      AND employee_id = _employee_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.check_is_supervisor_of_task(_task_id UUID, _supervisor_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _task_id IS NULL OR _supervisor_id IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN (
    -- Supervisor of any assigned employee on this task
    EXISTS (
      SELECT 1
      FROM public.task_assignees ta
      JOIN public.supervisor_employees se ON ta.user_id = se.employee_id
      WHERE ta.task_id = _task_id
        AND se.supervisor_id = _supervisor_id
    )
    OR
    -- Supervisor of the employee who created this task
    EXISTS (
      SELECT 1
      FROM public.tasks t
      JOIN public.supervisor_employees se ON t.created_by = se.employee_id
      WHERE t.id = _task_id
        AND se.supervisor_id = _supervisor_id
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.can_user_manage_task(_task_id UUID, _user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _task_id IS NULL OR _user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN (
    public.is_admin(_user_id)
    OR public.has_role(_user_id, 'manager')
    OR public.check_is_supervisor_of_task(_task_id, _user_id)
    OR (
      public.has_role(_user_id, 'supervisor')
      AND EXISTS (
        SELECT 1 FROM public.tasks
        WHERE id = _task_id AND created_by = _user_id
      )
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_task_edit_allowed_for_creator(_task_id UUID, _user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.tasks t
    WHERE t.id = _task_id
      AND (
        t.allow_employee_edit = TRUE
        OR (t.created_by = _user_id AND t.created_at >= NOW() - INTERVAL '5 minutes')
      )
  );
END;
$$;

-- 4. RPC: Assign or update an employee's Superior/Supervisor (used in User Creation & Edit)
CREATE OR REPLACE FUNCTION public.assign_employee_supervisor(
  employee_id_param UUID,
  supervisor_id_param UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_authorized BOOLEAN := FALSE;
  target_is_employee BOOLEAN := FALSE;
  supervisor_valid BOOLEAN := FALSE;
BEGIN
  -- Verify caller is Admin, Manager, or has edit_only permission on users
  SELECT (
    public.is_admin(auth.uid())
    OR public.has_role(auth.uid(), 'manager')
    OR public.has_permission(auth.uid(), 'users', 'edit_only')
  ) INTO caller_authorized;

  IF NOT caller_authorized THEN
    RAISE EXCEPTION 'Only authorized administrators or managers can assign a superior';
  END IF;

  -- Check if target user is an employee
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = employee_id_param AND role = 'employee'
  ) INTO target_is_employee;

  IF supervisor_id_param IS NULL THEN
    IF target_is_employee THEN
      RAISE EXCEPTION 'Every Employee role requires an assigned Superior/Supervisor';
    END IF;

    DELETE FROM public.supervisor_employees
    WHERE employee_id = employee_id_param;
    RETURN TRUE;
  END IF;

  IF supervisor_id_param = employee_id_param THEN
    RAISE EXCEPTION 'A user cannot be assigned as their own superior';
  END IF;

  -- Verify the chosen superior holds a superior-level role (supervisor, manager, or admin)
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = supervisor_id_param
      AND role IN ('supervisor', 'manager', 'admin')
  ) INTO supervisor_valid;

  IF NOT supervisor_valid THEN
    RAISE EXCEPTION 'Selected superior must have Supervisor, Manager, or Admin role';
  END IF;

  -- Replace existing superior mapping for this user with the newly assigned primary superior
  DELETE FROM public.supervisor_employees
  WHERE employee_id = employee_id_param;

  INSERT INTO public.supervisor_employees (supervisor_id, employee_id)
  VALUES (supervisor_id_param, employee_id_param)
  ON CONFLICT (supervisor_id, employee_id) DO NOTHING;

  RETURN TRUE;
END;
$$;

-- 5. RPC: Toggle Employee Edit Access on a Task (Admin / Manager / Relevant Superior only)
CREATE OR REPLACE FUNCTION public.toggle_task_employee_edit(
  task_id_param UUID,
  allow_edit_param BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.can_user_manage_task(task_id_param, auth.uid()) THEN
    RAISE EXCEPTION 'Only an Admin or the relevant Superior can enable or disable task editing for employees';
  END IF;

  UPDATE public.tasks
  SET
    allow_employee_edit = allow_edit_param,
    edit_permission_updated_by = auth.uid(),
    edit_permission_updated_at = NOW()
  WHERE id = task_id_param;

  RETURN allow_edit_param;
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_superior_of_user(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_is_supervisor_of_task(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_user_manage_task(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_task_edit_allowed_for_creator(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_employee_supervisor(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_task_employee_edit(UUID, BOOLEAN) TO authenticated;

-- 6. Triggers on public.tasks enforcing default disabled edit & Superior authorization policy

CREATE OR REPLACE FUNCTION public.enforce_task_insert_edit_default()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_superior_or_admin BOOLEAN := FALSE;
BEGIN
  IF NEW.allow_employee_edit IS NULL THEN
    NEW.allow_employee_edit := FALSE;
  END IF;

  -- Non-superiors (regular employees) can never create a task with edit enabled
  IF auth.uid() IS NOT NULL THEN
    SELECT (
      public.is_admin(auth.uid())
      OR public.has_role(auth.uid(), 'manager')
      OR public.has_role(auth.uid(), 'supervisor')
    ) INTO is_superior_or_admin;

    IF NOT is_superior_or_admin THEN
      NEW.allow_employee_edit := FALSE;
      NEW.edit_permission_updated_by := NULL;
      NEW.edit_permission_updated_at := NULL;
    ELSIF NEW.allow_employee_edit = TRUE THEN
      NEW.edit_permission_updated_by := auth.uid();
      NEW.edit_permission_updated_at := NOW();
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_task_insert_edit_default ON public.tasks;
CREATE TRIGGER trg_enforce_task_insert_edit_default
  BEFORE INSERT ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_task_insert_edit_default();

CREATE OR REPLACE FUNCTION public.enforce_task_edit_and_approval_policy()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id UUID := auth.uid();
  is_authority BOOLEAN := FALSE;
  spec_fields_changed BOOLEAN := FALSE;
BEGIN
  -- Allow service-role / SQL migrations where auth.uid() is NULL
  IF caller_id IS NULL THEN
    RETURN NEW;
  END IF;

  is_authority := public.can_user_manage_task(OLD.id, caller_id);

  IF is_authority THEN
    -- Track metadata when authority toggles allow_employee_edit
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

  -- 3. Cannot directly self-complete a task to 'completed' without Superior approval
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'Superior authorization is required to complete tasks. Please submit for Superior approval.';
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

-- 7. Update RLS Policies for Superior-level Monitoring & Approvals

-- 7a. supervisor_employees: Allow Admins, Managers, Supervisors, and Employees to view relevant mappings
DROP POLICY IF EXISTS "Only Admins can manage supervisor teams" ON public.supervisor_employees;
DROP POLICY IF EXISTS "Users can view relevant team mappings" ON public.supervisor_employees;

CREATE POLICY "Admins and Managers can manage supervisor teams"
ON public.supervisor_employees FOR ALL
TO authenticated
USING (public.is_admin(auth.uid()) OR public.has_role(auth.uid(), 'manager'))
WITH CHECK (public.is_admin(auth.uid()) OR public.has_role(auth.uid(), 'manager'));

CREATE POLICY "Users can view relevant team mappings"
ON public.supervisor_employees FOR SELECT
TO authenticated
USING (
  public.is_admin(auth.uid())
  OR public.has_role(auth.uid(), 'manager')
  OR auth.uid() = supervisor_id
  OR auth.uid() = employee_id
);

-- 7b. tasks SELECT: include supervisor monitoring of both assigned and self-created team tasks
DROP POLICY IF EXISTS "Tasks selection policy" ON public.tasks;
CREATE POLICY "Tasks selection policy"
ON public.tasks FOR SELECT
TO authenticated
USING (
  auth.uid() = created_by
  OR EXISTS (
    SELECT 1 FROM public.task_assignees
    WHERE task_id = tasks.id AND user_id = auth.uid()
  )
  OR public.is_admin(auth.uid())
  OR public.has_role(auth.uid(), 'manager')
  OR public.check_is_supervisor_of_task(id, auth.uid())
);

-- 7c. tasks UPDATE: Authorities + assigned/created users (guarded by trigger above)
DROP POLICY IF EXISTS "Admins and Supervisors can update tasks" ON public.tasks;
DROP POLICY IF EXISTS "Users can update their assigned tasks" ON public.tasks;
DROP POLICY IF EXISTS "Authorized users can update tasks" ON public.tasks;

CREATE POLICY "Authorized users can update tasks"
ON public.tasks FOR UPDATE
TO authenticated
USING (
  public.is_admin(auth.uid())
  OR public.has_role(auth.uid(), 'manager')
  OR public.check_is_supervisor_of_task(id, auth.uid())
  OR auth.uid() = created_by
  OR EXISTS (
    SELECT 1 FROM public.task_assignees
    WHERE task_id = tasks.id AND user_id = auth.uid()
  )
);

-- 7d. task_assignees: Separate SELECT from write operations so employees cannot silently reassign tasks
DROP POLICY IF EXISTS "Task assignees access policy" ON public.task_assignees;
DROP POLICY IF EXISTS "Task assignees select policy" ON public.task_assignees;
DROP POLICY IF EXISTS "Task assignees write policy" ON public.task_assignees;

CREATE POLICY "Task assignees select policy"
ON public.task_assignees FOR SELECT
TO authenticated
USING (
  auth.uid() = user_id
  OR public.is_admin(auth.uid())
  OR public.has_role(auth.uid(), 'manager')
  OR public.check_is_task_creator(task_id, auth.uid())
  OR public.check_is_supervisor_of_task(task_id, auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.supervisor_employees
    WHERE supervisor_id = auth.uid() AND employee_id = task_assignees.user_id
  )
);

CREATE POLICY "Task assignees write policy"
ON public.task_assignees FOR ALL
TO authenticated
USING (
  public.can_user_manage_task(task_id, auth.uid())
  OR (
    public.check_is_task_creator(task_id, auth.uid())
    AND public.is_task_edit_allowed_for_creator(task_id, auth.uid())
  )
)
WITH CHECK (
  public.can_user_manage_task(task_id, auth.uid())
  OR (
    public.check_is_task_creator(task_id, auth.uid())
    AND public.is_task_edit_allowed_for_creator(task_id, auth.uid())
  )
);

-- 7e. task_extension_requests: Allow assigned Superiors and Managers to view & approve/reject team requests
DROP POLICY IF EXISTS "Superiors can view team extension requests" ON public.task_extension_requests;
DROP POLICY IF EXISTS "Superiors can update team extension requests" ON public.task_extension_requests;

CREATE POLICY "Superiors can view team extension requests"
ON public.task_extension_requests FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'manager')
  OR public.is_superior_of_user(auth.uid(), requester_id)
  OR public.check_is_supervisor_of_task(task_id, auth.uid())
);

CREATE POLICY "Superiors can update team extension requests"
ON public.task_extension_requests FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'manager')
  OR public.is_superior_of_user(auth.uid(), requester_id)
  OR public.check_is_supervisor_of_task(task_id, auth.uid())
);

-- 8. Report Email Delivery Audit Log table
CREATE TABLE IF NOT EXISTS public.report_email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sent_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  report_type TEXT NOT NULL,
  date_range_label TEXT,
  file_name TEXT,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.report_email_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert report email logs" ON public.report_email_logs;
DROP POLICY IF EXISTS "Users can view own or admin report email logs" ON public.report_email_logs;

CREATE POLICY "Users can insert report email logs"
ON public.report_email_logs FOR INSERT
TO authenticated
WITH CHECK (sent_by = auth.uid());

CREATE POLICY "Users can view own or admin report email logs"
ON public.report_email_logs FOR SELECT
TO authenticated
USING (
  sent_by = auth.uid()
  OR public.is_admin(auth.uid())
  OR public.has_role(auth.uid(), 'manager')
);
