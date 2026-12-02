import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  Lock,
  Unlock,
  Eye,
  CalendarDays,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import Alert from '@/utils/alert';
import { useQueryClient } from '@tanstack/react-query';

interface PendingApprovalTask {
  id: string;
  title: string;
  task_identification_code?: string | null;
  priority: string;
  due_date?: string | null;
  proof_photo_url?: string | null;
  completed_at?: string | null;
  allow_employee_edit: boolean;
  assigneeNames: string[];
  assigneeIds: string[];
}

interface ExtensionRequestItem {
  id: string;
  task_id: string;
  requester_id: string;
  requester_role: string;
  request_type: string;
  reason: string;
  proposed_due_date: string;
  status: string;
  created_at: string;
  taskTitle: string;
  requesterName: string;
}

interface ActiveTeamTaskControl {
  id: string;
  title: string;
  status: string;
  priority: string;
  allow_employee_edit: boolean;
  assigneeNames: string[];
}

interface SuperiorApprovalsPanelProps {
  title?: string;
  description?: string;
}

export const SuperiorApprovalsPanel: React.FC<SuperiorApprovalsPanelProps> = ({
  title = 'Superior Authorization & Monitoring Center',
  description = 'Approve team task completions, review deadline extensions, and control employee task edit permissions.',
}) => {
  const { user, isAdmin, isManager, isSupervisor } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingTasks, setPendingTasks] = useState<PendingApprovalTask[]>([]);
  const [extensionRequests, setExtensionRequests] = useState<ExtensionRequestItem[]>([]);
  const [activeTasks, setActiveTasks] = useState<ActiveTeamTaskControl[]>([]);

  const fetchSuperiorQueues = useCallback(async () => {
    if (!user?.id || (!isAdmin && !isManager && !isSupervisor)) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      // RLS automatically scopes tasks and extension requests to this Superior's team (or all for Admin/Manager)
      const [tasksRes, extRes, assigneesRes, profilesRes] = await Promise.all([
        supabase
          .from('tasks')
          .select(
            'id, title, status, priority, due_date, proof_photo_url, completed_at, task_identification_code, allow_employee_edit',
          )
          .in('status', ['pending_approval', 'in_progress', 'not_started', 'pending', 'rejected'])
          .order('updated_at', { ascending: false })
          .limit(50),
        (supabase as any)
          .from('task_extension_requests')
          .select('*')
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
        supabase.from('task_assignees').select('task_id, user_id'),
        supabase.from('profiles').select('id, full_name'),
      ]);

      const profileMap = new Map<string, string>(
        (profilesRes.data || []).map((p: any) => [p.id, p.full_name]),
      );

      const assigneesByTask = new Map<string, { ids: string[]; names: string[] }>();
      (assigneesRes.data || []).forEach((a: any) => {
        const entry = assigneesByTask.get(a.task_id) || { ids: [], names: [] };
        entry.ids.push(a.user_id);
        const name = profileMap.get(a.user_id);
        if (name) entry.names.push(name);
        assigneesByTask.set(a.task_id, entry);
      });

      const rawTasks = (tasksRes.data || []) as any[];
      const taskTitleMap = new Map<string, string>(rawTasks.map((t) => [t.id, t.title]));

      const pendingList: PendingApprovalTask[] = rawTasks
        .filter((t) => t.status === 'pending_approval')
        .map((t) => {
          const info = assigneesByTask.get(t.id) || { ids: [], names: [] };
          return {
            id: t.id,
            title: t.title,
            task_identification_code: t.task_identification_code,
            priority: t.priority || 'medium',
            due_date: t.due_date,
            proof_photo_url: t.proof_photo_url,
            completed_at: t.completed_at,
            allow_employee_edit: Boolean(t.allow_employee_edit),
            assigneeNames: info.names,
            assigneeIds: info.ids,
          };
        });

      const activeList: ActiveTeamTaskControl[] = rawTasks
        .filter((t) => t.status !== 'completed' && t.status !== 'cancelled')
        .slice(0, 15)
        .map((t) => {
          const info = assigneesByTask.get(t.id) || { ids: [], names: [] };
          return {
            id: t.id,
            title: t.title,
            status: t.status,
            priority: t.priority || 'medium',
            allow_employee_edit: Boolean(t.allow_employee_edit),
            assigneeNames: info.names,
          };
        });

      const extRaw = (extRes.data || []) as any[];
      // Fetch missing task titles for extension requests if any weren't in rawTasks
      const missingTaskIds = extRaw
        .map((r) => r.task_id)
        .filter((tid) => !taskTitleMap.has(tid));
      if (missingTaskIds.length > 0) {
        const { data: extraTasks } = await supabase
          .from('tasks')
          .select('id, title')
          .in('id', missingTaskIds);
        (extraTasks || []).forEach((t: any) => taskTitleMap.set(t.id, t.title));
      }

      const extList: ExtensionRequestItem[] = extRaw.map((r) => ({
        id: r.id,
        task_id: r.task_id,
        requester_id: r.requester_id,
        requester_role: r.requester_role,
        request_type: r.request_type,
        reason: r.reason,
        proposed_due_date: r.proposed_due_date,
        status: r.status,
        created_at: r.created_at,
        taskTitle: taskTitleMap.get(r.task_id) || 'Task',
        requesterName: profileMap.get(r.requester_id) || 'Team Member',
      }));

      setPendingTasks(pendingList);
      setExtensionRequests(extList);
      setActiveTasks(activeList);
    } catch (err) {
      console.error('Error fetching superior queues:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id, isAdmin, isManager, isSupervisor]);

  useEffect(() => {
    void fetchSuperiorQueues();
  }, [fetchSuperiorQueues]);

  const handleApproveTask = async (task: PendingApprovalTask) => {
    const confirmed = await Alert.confirm(
      'Approve Task',
      `Approve "${task.title}" and mark it as Completed?`,
    );
    if (!confirmed) return;

    setBusyId(task.id);
    try {
      const { error } = await supabase
        .from('tasks')
        .update({
          status: 'completed',
          approved_by: user?.id,
          approved_at: new Date().toISOString(),
        })
        .eq('id', task.id);

      if (error) throw error;

      if (task.assigneeIds.length > 0) {
        try {
          await supabase.from('notifications').insert(
            task.assigneeIds.map((uid) => ({
              user_id: uid,
              type: 'success',
              title: 'Task Approved by Superior',
              message: `Your task "${task.title}" has been approved and marked Completed.`,
              action_url: `/tasks?taskId=${task.id}`,
              action_label: 'View Task',
            })),
          );
        } catch {
          // Best-effort notification
        }
      }

      Alert.success('Approved', 'Task has been approved and marked completed.');
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void fetchSuperiorQueues();
    } catch (err: any) {
      Alert.error('Error', err?.message || 'Failed to approve task');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectTask = async (task: PendingApprovalTask) => {
    const reason = await Alert.prompt(
      'Reject Task',
      'Provide a reason for sending this task back for revision:',
      'Enter rejection reason...',
      'Reject Task',
    );
    if (!reason) return;

    setBusyId(task.id);
    try {
      const { error } = await supabase
        .from('tasks')
        .update({
          status: 'in_progress',
          rejected_by: user?.id,
          rejected_at: new Date().toISOString(),
          rejection_reason: reason,
          proof_photo_url: null,
          completed_at: null,
        })
        .eq('id', task.id);

      if (error) throw error;

      if (task.assigneeIds.length > 0) {
        try {
          await supabase.from('notifications').insert(
            task.assigneeIds.map((uid) => ({
              user_id: uid,
              type: 'error',
              title: 'Task Revision Requested',
              message: `Your task "${task.title}" was returned by your Superior. Reason: ${reason}`,
              action_url: `/tasks?taskId=${task.id}`,
              action_label: 'Open Task',
            })),
          );
        } catch {
          // Best-effort notification
        }
      }

      Alert.success('Returned for Revision', 'Task has been returned to the assigned employee.');
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void fetchSuperiorQueues();
    } catch (err: any) {
      Alert.error('Error', err?.message || 'Failed to reject task');
    } finally {
      setBusyId(null);
    }
  };

  const handleExtensionDecision = async (
    req: ExtensionRequestItem,
    decision: 'approved' | 'rejected',
  ) => {
    setBusyId(req.id);
    try {
      const updatePayload: Record<string, any> = {
        status: decision,
        reviewed_by: user?.id,
        reviewed_at: new Date().toISOString(),
      };

      const { error: reqErr } = await (supabase as any)
        .from('task_extension_requests')
        .update(updatePayload)
        .eq('id', req.id);

      if (reqErr) throw reqErr;

      if (decision === 'approved') {
        await supabase
          .from('tasks')
          .update({ due_date: req.proposed_due_date })
          .eq('id', req.task_id);
      }

      try {
        await supabase.from('notifications').insert({
          user_id: req.requester_id,
          type: decision === 'approved' ? 'success' : 'warning',
          title: `Extension Request ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
          message:
            decision === 'approved'
              ? `Your deadline extension for "${req.taskTitle}" was approved by your Superior.`
              : `Your deadline extension for "${req.taskTitle}" was declined by your Superior.`,
          action_url: `/tasks?taskId=${req.task_id}`,
          action_label: 'View Task',
        });
      } catch {
        // Best-effort notification
      }

      Alert.success(
        decision === 'approved' ? 'Extension Approved' : 'Extension Rejected',
        decision === 'approved'
          ? 'Task due date has been updated.'
          : 'Extension request has been declined.',
      );
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void fetchSuperiorQueues();
    } catch (err: any) {
      Alert.error('Error', err?.message || 'Failed to update extension request');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleEmployeeEdit = async (taskId: string, nextValue: boolean) => {
    setBusyId(taskId);
    try {
      const { error: rpcError } = await (supabase as any).rpc('toggle_task_employee_edit', {
        task_id_param: taskId,
        allow_edit_param: nextValue,
      });

      if (rpcError) {
        const isMissing =
          rpcError.code === '42883' ||
          String(rpcError.message || '').toLowerCase().includes('toggle_task_employee_edit');
        if (!isMissing) throw rpcError;

        const { error: fallbackErr } = await supabase
          .from('tasks')
          .update({ allow_employee_edit: nextValue } as any)
          .eq('id', taskId);
        if (fallbackErr) throw fallbackErr;
      }

      setActiveTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, allow_employee_edit: nextValue } : t)),
      );
      setPendingTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, allow_employee_edit: nextValue } : t)),
      );
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    } catch (err: any) {
      Alert.error('Permission Update Failed', err?.message || 'Could not update edit access');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card className="border-primary/25 shadow-sm">
      <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <CardTitle className="text-lg sm:text-xl flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" />
            {title}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30">
            {pendingTasks.length} Task Approvals
          </Badge>
          <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30">
            {extensionRequests.length} Extensions
          </Badge>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={() => void fetchSuperiorQueues()}
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm">Loading superior approval queues...</span>
          </div>
        ) : (
          <Tabs defaultValue="approvals" className="w-full">
            <TabsList className="grid w-full grid-cols-3 h-auto p-1">
              <TabsTrigger value="approvals" className="text-xs sm:text-sm py-1.5">
                Task Approvals ({pendingTasks.length})
              </TabsTrigger>
              <TabsTrigger value="extensions" className="text-xs sm:text-sm py-1.5">
                Extensions ({extensionRequests.length})
              </TabsTrigger>
              <TabsTrigger value="edit_controls" className="text-xs sm:text-sm py-1.5">
                Employee Edit Control ({activeTasks.length})
              </TabsTrigger>
            </TabsList>

            {/* Tab 1: Pending Task Approvals */}
            <TabsContent value="approvals" className="space-y-3 mt-4">
              {pendingTasks.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground border border-dashed rounded-xl">
                  <CheckCircle2 className="w-9 h-9 mx-auto mb-2 text-emerald-500 opacity-70" />
                  <p className="text-sm font-medium">All caught up! No pending task approvals.</p>
                </div>
              ) : (
                pendingTasks.map((task) => (
                  <div
                    key={task.id}
                    className="p-4 rounded-xl border border-indigo-500/25 bg-indigo-500/5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-foreground">{task.title}</span>
                        {task.task_identification_code && (
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {task.task_identification_code}
                          </Badge>
                        )}
                        <Badge variant="outline" className="text-[10px] capitalize">
                          {task.priority}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Employee(s):{' '}
                        <strong className="text-foreground">
                          {task.assigneeNames.join(', ') || 'Unassigned'}
                        </strong>
                        {task.completed_at && (
                          <> • Submitted {new Date(task.completed_at).toLocaleString()}</>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {task.proof_photo_url && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs"
                          onClick={() => window.open(task.proof_photo_url!, '_blank')}
                        >
                          <Eye className="h-3.5 w-3.5 mr-1" />
                          Proof
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        onClick={() => navigate(`/tasks?taskId=${task.id}`)}
                      >
                        Details
                      </Button>
                      <Button
                        size="sm"
                        variant="success"
                        className="text-xs"
                        disabled={busyId === task.id}
                        onClick={() => handleApproveTask(task)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="text-xs"
                        disabled={busyId === task.id}
                        onClick={() => handleRejectTask(task)}
                      >
                        <XCircle className="h-3.5 w-3.5 mr-1" />
                        Reject
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </TabsContent>

            {/* Tab 2: Pending Extension Requests */}
            <TabsContent value="extensions" className="space-y-3 mt-4">
              {extensionRequests.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground border border-dashed rounded-xl">
                  <Clock className="w-9 h-9 mx-auto mb-2 opacity-40" />
                  <p className="text-sm font-medium">No pending deadline extension requests.</p>
                </div>
              ) : (
                extensionRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 rounded-xl border border-amber-500/25 bg-amber-500/5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm">{req.taskTitle}</span>
                        <Badge variant="outline" className="text-[10px] capitalize">
                          {req.request_type}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Requested by <strong className="text-foreground">{req.requesterName}</strong> ({req.requester_role})
                      </p>
                      <p className="text-xs text-foreground/90 italic">"{req.reason}"</p>
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1">
                        <CalendarDays className="h-3 w-3" />
                        Proposed New Due Date: {new Date(req.proposed_due_date).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="success"
                        className="text-xs"
                        disabled={busyId === req.id}
                        onClick={() => handleExtensionDecision(req, 'approved')}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="text-xs"
                        disabled={busyId === req.id}
                        onClick={() => handleExtensionDecision(req, 'rejected')}
                      >
                        <XCircle className="h-3.5 w-3.5 mr-1" />
                        Decline
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </TabsContent>

            {/* Tab 3: Employee Task Edit Access Control */}
            <TabsContent value="edit_controls" className="space-y-2.5 mt-4">
              <p className="text-xs text-muted-foreground mb-2">
                Task editing is <strong>disabled by default</strong> for employees. Toggle edit access below for specific team tasks when revision is required.
              </p>
              {activeTasks.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground border border-dashed rounded-xl">
                  <p className="text-sm">No active team tasks to manage.</p>
                </div>
              ) : (
                activeTasks.map((task) => (
                  <div
                    key={task.id}
                    className="p-3 rounded-xl border border-border bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm truncate">{task.title}</span>
                        <Badge variant="outline" className="text-[10px] capitalize shrink-0">
                          {task.status.replace('_', ' ')}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground truncate">
                        Assigned: {task.assigneeNames.join(', ') || 'Unassigned'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Badge
                        variant="outline"
                        className={
                          task.allow_employee_edit
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[11px]'
                            : 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-400/30 text-[11px]'
                        }
                      >
                        {task.allow_employee_edit ? 'Employee Edit Enabled' : 'Edit Locked (Default)'}
                      </Badge>
                      <Button
                        size="sm"
                        variant={task.allow_employee_edit ? 'outline' : 'default'}
                        className="text-xs gap-1.5"
                        disabled={busyId === task.id}
                        onClick={() => handleToggleEmployeeEdit(task.id, !task.allow_employee_edit)}
                      >
                        {task.allow_employee_edit ? (
                          <>
                            <Lock className="h-3.5 w-3.5" />
                            Lock Edit
                          </>
                        ) : (
                          <>
                            <Unlock className="h-3.5 w-3.5" />
                            Enable Edit
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </TabsContent>
          </Tabs>
        )}
      </CardContent>
    </Card>
  );
};

export default SuperiorApprovalsPanel;
