import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  format,
  startOfDay,
  endOfDay,
  subDays,
  startOfWeek,
  endOfWeek,
  subWeeks,
  startOfMonth,
  endOfMonth,
  subMonths,
  startOfYear,
  endOfYear,
  subYears,
} from 'date-fns';
import { supabase } from '@/integrations/supabase/client';

export type ReportPreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'last_year'
  | 'custom';

export interface DateRangeWindow {
  from: Date;
  to: Date;
  label: string;
}

export interface ReportPresetOption {
  key: Exclude<ReportPreset, 'custom'>;
  label: string;
  shortLabel: string;
}

export const REPORT_PRESETS: ReportPresetOption[] = [
  { key: 'today', label: 'Today', shortLabel: 'Today' },
  { key: 'yesterday', label: 'Yesterday', shortLabel: 'Yesterday' },
  { key: 'this_week', label: 'This Week', shortLabel: 'This Week' },
  { key: 'last_week', label: 'Last Week', shortLabel: 'Last Week' },
  { key: 'this_month', label: 'This Month', shortLabel: 'This Month' },
  { key: 'last_month', label: 'Last Month', shortLabel: 'Last Month' },
  { key: 'this_year', label: 'This Year', shortLabel: 'This Year' },
  { key: 'last_year', label: 'Last Year', shortLabel: 'Last Year' },
];

export const getPresetDateRange = (
  preset: ReportPreset,
  customRange?: { from?: Date; to?: Date },
): DateRangeWindow => {
  const now = new Date();
  switch (preset) {
    case 'today':
      return {
        from: startOfDay(now),
        to: endOfDay(now),
        label: `Today (${format(now, 'dd MMM yyyy')})`,
      };
    case 'yesterday': {
      const y = subDays(now, 1);
      return {
        from: startOfDay(y),
        to: endOfDay(y),
        label: `Yesterday (${format(y, 'dd MMM yyyy')})`,
      };
    }
    case 'this_week': {
      const from = startOfWeek(now, { weekStartsOn: 1 });
      const to = endOfWeek(now, { weekStartsOn: 1 });
      return {
        from,
        to,
        label: `This Week (${format(from, 'dd MMM')} - ${format(to, 'dd MMM yyyy')})`,
      };
    }
    case 'last_week': {
      const prev = subWeeks(now, 1);
      const from = startOfWeek(prev, { weekStartsOn: 1 });
      const to = endOfWeek(prev, { weekStartsOn: 1 });
      return {
        from,
        to,
        label: `Last Week (${format(from, 'dd MMM')} - ${format(to, 'dd MMM yyyy')})`,
      };
    }
    case 'this_month': {
      const from = startOfMonth(now);
      const to = endOfMonth(now);
      return {
        from,
        to,
        label: `This Month (${format(now, 'MMMM yyyy')})`,
      };
    }
    case 'last_month': {
      const prev = subMonths(now, 1);
      const from = startOfMonth(prev);
      const to = endOfMonth(prev);
      return {
        from,
        to,
        label: `Last Month (${format(prev, 'MMMM yyyy')})`,
      };
    }
    case 'this_year': {
      const from = startOfYear(now);
      const to = endOfYear(now);
      return {
        from,
        to,
        label: `This Year (${format(now, 'yyyy')})`,
      };
    }
    case 'last_year': {
      const prev = subYears(now, 1);
      const from = startOfYear(prev);
      const to = endOfYear(prev);
      return {
        from,
        to,
        label: `Last Year (${format(prev, 'yyyy')})`,
      };
    }
    case 'custom': {
      const from = customRange?.from ? startOfDay(customRange.from) : startOfMonth(now);
      const to = customRange?.to ? endOfDay(customRange.to) : endOfDay(from);
      return {
        from,
        to,
        label:
          format(from, 'yyyy-MM-dd') === format(to, 'yyyy-MM-dd')
            ? format(from, 'dd MMM yyyy')
            : `${format(from, 'dd MMM yyyy')} - ${format(to, 'dd MMM yyyy')}`,
      };
    }
  }
};

export interface ReportTaskRow {
  rowId: string;
  taskId: string;
  taskCode: string;
  taskTitle: string;
  taskCreationDate: string;
  taskCreationDateTime: string;
  createdAtIso: string;
  dateKey: string;
  userId: string;
  role: string;
  rawRole: string;
  name: string;
  email: string;
  department: string;
  superiorName: string;
  completionPercentage: number;
  taskStatus: string;
  rawStatus: string;
  priority: string;
  dueDate: string;
  jobNumber: string;
  isOverdue: boolean;
}

export interface ReportExpenseRow {
  id: string;
  dateKey: string;
  createdAt: string;
  employeeId: string;
  employeeName: string;
  employeeRole: string;
  category: string;
  description: string;
  amount: number;
  status: string;
}

export interface DailyReportSummary {
  dateKey: string;
  dateLabel: string;
  rows: ReportTaskRow[];
  expenses: ReportExpenseRow[];
  uniqueTaskCount: number;
  completedCount: number;
  inProgressCount: number;
  pendingApprovalCount: number;
  notStartedCount: number;
  rejectedCount: number;
  overdueCount: number;
  avgCompletionPercentage: number;
  totalExpenseAmount: number;
  approvedExpenseAmount: number;
  pendingExpenseCount: number;
  activeEmployeesCount: number;
}

export interface MonthlyRollup {
  monthIndex: number;
  monthKey: string;
  monthLabel: string;
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  pendingApprovalTasks: number;
  avgCompletionPercentage: number;
  totalExpenses: number;
  activeDaysCount: number;
}

export interface EmployeeReportSummary {
  userId: string;
  name: string;
  email: string;
  role: string;
  department: string;
  superiorName: string;
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  pendingApprovalTasks: number;
  avgCompletionPercentage: number;
}

export interface AnalyticsData {
  tasks: {
    total: number;
    completed: number;
    pending: number;
    pendingApproval: number;
    notStarted: number;
    inProgress: number;
    rejected: number;
    overdue: number;
    byPriority: { [key: string]: number };
    byStatus: { [key: string]: number };
    completionRate: number;
    avgProgressPercentage: number;
  };
  expenses: {
    total: number;
    approved: number;
    pending: number;
    rejected: number;
    byCategory: Array<{ category: string; amount: number }>;
    avgAmount: number;
  };
  inventory: {
    totalItems: number;
    lowStock: number;
    totalValue: number;
    movements: number;
    alerts: number;
  };
  users: {
    total: number;
    active: number;
    byRole: { [key: string]: number };
  };
}

export interface ReportFilters {
  roleFilter?: string;
  employeeFilter?: string;
  statusFilter?: string;
}

const formatRoleLabel = (role?: string | null): string => {
  if (!role) return 'Employee';
  return role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
};

const formatStatusLabel = (status?: string | null): string => {
  if (!status) return 'Not Started';
  return status
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
};

export const computeTaskCompletionPercentage = (
  status?: string | null,
  estimatedHours?: number | null,
  spentSeconds?: number | null,
): number => {
  const s = status || 'not_started';
  if (s === 'completed') return 100;
  if (s === 'pending_approval') return 80;
  if (s === 'cancelled') return 0;
  if (s === 'not_started') return 0;
  if (s === 'pending') return 10;
  if (s === 'rejected') return 15;
  if (s === 'in_progress') {
    if (estimatedHours && estimatedHours > 0 && spentSeconds && spentSeconds > 0) {
      const ratio = Math.round((spentSeconds / (estimatedHours * 3600)) * 100);
      return Math.min(90, Math.max(15, ratio));
    }
    return 55;
  }
  return 0;
};

const toLocalDateKey = (isoString: string): string => {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return format(new Date(), 'yyyy-MM-dd');
  return format(d, 'yyyy-MM-dd');
};

export const useReports = (
  preset: ReportPreset,
  visibleMonth: Date,
  customRange?: { from?: Date; to?: Date },
  filters?: ReportFilters,
) => {
  const dateRange = useMemo(
    () => getPresetDateRange(preset, customRange),
    [preset, customRange?.from?.getTime(), customRange?.to?.getTime()],
  );

  // Fetch window covers BOTH the active preset range AND the currently browsed calendar month/year
  const fetchBounds = useMemo(() => {
    const monthStart = startOfMonth(visibleMonth);
    const monthEnd = endOfMonth(visibleMonth);
    const from = dateRange.from < monthStart ? dateRange.from : monthStart;
    const to = dateRange.to > monthEnd ? dateRange.to : monthEnd;
    return {
      fromIso: from.toISOString(),
      toIso: to.toISOString(),
      cacheKey: `${format(from, 'yyyy-MM-dd')}_${format(to, 'yyyy-MM-dd')}`,
    };
  }, [dateRange.from, dateRange.to, visibleMonth]);

  const { data: rawDataset, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['reports_calendar_dataset', fetchBounds.cacheKey],
    queryFn: async () => {
      const [
        tasksResult,
        assigneesResult,
        timeSummaryResult,
        transactionsResult,
        inventoryItemsResult,
        inventoryMovementsResult,
        inventoryAlertsResult,
        profilesResult,
        userRolesResult,
        supervisorLinksResult,
      ] = await Promise.all([
        supabase
          .from('tasks')
          .select('*, jobs (id, job_number, customer_name)')
          .gte('created_at', fetchBounds.fromIso)
          .lte('created_at', fetchBounds.toIso)
          .order('created_at', { ascending: false }),
        supabase.from('task_assignees').select('task_id, user_id'),
        (supabase as any).from('v_task_time_summary').select('task_id, spent_seconds'),
        supabase
          .from('petty_cash_transactions')
          .select('*, petty_cash_categories (name)')
          .gte('created_at', fetchBounds.fromIso)
          .lte('created_at', fetchBounds.toIso)
          .order('created_at', { ascending: false }),
        supabase
          .from('inventory_items')
          .select('*, stock_levels (current_quantity)')
          .eq('is_active', true),
        supabase
          .from('stock_movements')
          .select('id, created_at')
          .gte('created_at', fetchBounds.fromIso)
          .lte('created_at', fetchBounds.toIso),
        supabase.from('inventory_alerts').select('id').eq('is_resolved', false),
        supabase.from('profiles').select('id, full_name, email, phone, department'),
        supabase.from('user_roles').select('user_id, role'),
        supabase.from('supervisor_employees').select('supervisor_id, employee_id'),
      ]);

      return {
        tasks: (tasksResult.data || []) as any[],
        assignees: (assigneesResult.data || []) as Array<{ task_id: string; user_id: string }>,
        timeSummary: (timeSummaryResult.data || []) as Array<{ task_id: string; spent_seconds: number }>,
        transactions: (transactionsResult.data || []) as any[],
        inventoryItems: (inventoryItemsResult.data || []) as any[],
        inventoryMovements: (inventoryMovementsResult.data || []) as any[],
        inventoryAlerts: (inventoryAlertsResult.data || []) as any[],
        profiles: (profilesResult.data || []) as Array<{
          id: string;
          full_name: string;
          email: string;
          phone: string | null;
          department: string | null;
        }>,
        userRoles: (userRolesResult.data || []) as Array<{ user_id: string; role: string }>,
        supervisorLinks: (supervisorLinksResult.data || []) as Array<{
          supervisor_id: string;
          employee_id: string;
        }>,
      };
    },
    staleTime: 2 * 60 * 1000,
  });

  const computed = useMemo(() => {
    const emptyAnalytics: AnalyticsData = {
      tasks: {
        total: 0,
        completed: 0,
        pending: 0,
        pendingApproval: 0,
        notStarted: 0,
        inProgress: 0,
        rejected: 0,
        overdue: 0,
        byPriority: {},
        byStatus: {},
        completionRate: 0,
        avgProgressPercentage: 0,
      },
      expenses: {
        total: 0,
        approved: 0,
        pending: 0,
        rejected: 0,
        byCategory: [],
        avgAmount: 0,
      },
      inventory: {
        totalItems: 0,
        lowStock: 0,
        totalValue: 0,
        movements: 0,
        alerts: 0,
      },
      users: {
        total: 0,
        active: 0,
        byRole: {},
      },
    };

    if (!rawDataset) {
      return {
        analytics: emptyAnalytics,
        rangeRows: [] as ReportTaskRow[],
        allRows: [] as ReportTaskRow[],
        rangeExpenses: [] as ReportExpenseRow[],
        dailySummaries: {} as Record<string, DailyReportSummary>,
        monthlyRollups: [] as MonthlyRollup[],
        employeeSummaries: [] as EmployeeReportSummary[],
        directory: [] as Array<{ id: string; full_name: string; email: string; role: string }>,
      };
    }

    const profileMap = new Map(rawDataset.profiles.map((p) => [p.id, p]));
    const rolePriority: Record<string, number> = { admin: 1, manager: 2, supervisor: 3, employee: 4 };
    const roleMap = new Map<string, string>();
    rawDataset.userRoles.forEach((ur) => {
      const existing = roleMap.get(ur.user_id);
      if (!existing || (rolePriority[ur.role] ?? 9) < (rolePriority[existing] ?? 9)) {
        roleMap.set(ur.user_id, ur.role);
      }
    });

    const superiorMap = new Map<string, string>();
    rawDataset.supervisorLinks.forEach((link) => {
      const supProfile = profileMap.get(link.supervisor_id);
      if (supProfile) {
        superiorMap.set(link.employee_id, supProfile.full_name);
      }
    });

    const timeMap = new Map<string, number>();
    rawDataset.timeSummary.forEach((ts) => {
      timeMap.set(ts.task_id, ts.spent_seconds || 0);
    });

    const assigneesByTask = new Map<string, string[]>();
    rawDataset.assignees.forEach((a) => {
      const list = assigneesByTask.get(a.task_id);
      if (list) list.push(a.user_id);
      else assigneesByTask.set(a.task_id, [a.user_id]);
    });

    const nowMs = Date.now();

    // Build enriched ReportTaskRow list across the entire fetched window
    const allRowsUnfiltered: ReportTaskRow[] = [];
    rawDataset.tasks.forEach((task) => {
      const createdAtIso = task.created_at || new Date().toISOString();
      const createdDate = new Date(createdAtIso);
      const dateKey = toLocalDateKey(createdAtIso);
      const spentSecs = timeMap.get(task.id) ?? 0;
      const pct = computeTaskCompletionPercentage(task.status, task.estimated_hours, spentSecs);
      const isOverdue =
        Boolean(task.due_date) &&
        new Date(task.due_date).getTime() < nowMs &&
        !['completed', 'cancelled'].includes(task.status || '');
      const jobObj = Array.isArray(task.jobs) ? task.jobs[0] : task.jobs;

      const assigneeIds = assigneesByTask.get(task.id) || [];
      const targetUserIds = assigneeIds.length > 0 ? assigneeIds : [task.created_by].filter(Boolean);

      if (targetUserIds.length === 0) {
        allRowsUnfiltered.push({
          rowId: `${task.id}_unassigned`,
          taskId: task.id,
          taskCode: task.task_identification_code || task.id.slice(0, 8).toUpperCase(),
          taskTitle: task.title || 'Untitled Task',
          taskCreationDate: format(createdDate, 'yyyy-MM-dd'),
          taskCreationDateTime: format(createdDate, 'yyyy-MM-dd HH:mm'),
          createdAtIso,
          dateKey,
          userId: '',
          role: 'Unassigned',
          rawRole: 'unassigned',
          name: 'Unassigned',
          email: '',
          department: '-',
          superiorName: '-',
          completionPercentage: pct,
          taskStatus: formatStatusLabel(task.status),
          rawStatus: task.status || 'not_started',
          priority: formatStatusLabel(task.priority || 'medium'),
          dueDate: task.due_date ? format(new Date(task.due_date), 'yyyy-MM-dd') : '-',
          jobNumber: jobObj?.job_number || '-',
          isOverdue,
        });
      } else {
        targetUserIds.forEach((uid) => {
          const prof = profileMap.get(uid);
          const rawRole = roleMap.get(uid) || 'employee';
          allRowsUnfiltered.push({
            rowId: `${task.id}_${uid}`,
            taskId: task.id,
            taskCode: task.task_identification_code || task.id.slice(0, 8).toUpperCase(),
            taskTitle: task.title || 'Untitled Task',
            taskCreationDate: format(createdDate, 'yyyy-MM-dd'),
            taskCreationDateTime: format(createdDate, 'yyyy-MM-dd HH:mm'),
            createdAtIso,
            dateKey,
            userId: uid,
            role: formatRoleLabel(rawRole),
            rawRole,
            name: prof?.full_name || 'Unknown User',
            email: prof?.email || '',
            department: prof?.department || '-',
            superiorName: superiorMap.get(uid) || (rawRole === 'employee' ? 'Unassigned' : '—'),
            completionPercentage: pct,
            taskStatus: formatStatusLabel(task.status),
            rawStatus: task.status || 'not_started',
            priority: formatStatusLabel(task.priority || 'medium'),
            dueDate: task.due_date ? format(new Date(task.due_date), 'yyyy-MM-dd') : '-',
            jobNumber: jobObj?.job_number || '-',
            isOverdue,
          });
        });
      }
    });

    // Apply optional role / employee / status filters consistently to calendar & summaries
    const matchesRowFilters = (row: ReportTaskRow) => {
      if (filters?.roleFilter && filters.roleFilter !== 'all' && row.rawRole !== filters.roleFilter) {
        return false;
      }
      if (filters?.employeeFilter && filters.employeeFilter !== 'all' && row.userId !== filters.employeeFilter) {
        return false;
      }
      if (filters?.statusFilter && filters.statusFilter !== 'all') {
        if (filters.statusFilter === 'overdue') {
          if (!row.isOverdue) return false;
        } else if (row.rawStatus !== filters.statusFilter) {
          return false;
        }
      }
      return true;
    };

    const allRows = allRowsUnfiltered.filter(matchesRowFilters);

    // Expenses across fetched window
    const allExpenses: ReportExpenseRow[] = rawDataset.transactions
      .map((tx) => {
        const createdAt = tx.created_at || new Date().toISOString();
        const empId = tx.employee_id || tx.requested_by || '';
        const prof = profileMap.get(empId);
        const rawRole = roleMap.get(empId) || 'employee';
        return {
          id: tx.id,
          dateKey: toLocalDateKey(createdAt),
          createdAt,
          employeeId: empId,
          employeeName: prof?.full_name || 'Unknown',
          employeeRole: formatRoleLabel(rawRole),
          category: tx.petty_cash_categories?.name || 'Uncategorized',
          description: tx.description || '-',
          amount: parseFloat(tx.amount?.toString() || '0') || 0,
          status: tx.status || 'pending',
        };
      })
      .filter((exp) => {
        if (filters?.employeeFilter && filters.employeeFilter !== 'all' && exp.employeeId !== filters.employeeFilter) {
          return false;
        }
        return true;
      });

    // Group into DailyReportSummary map (O(1) calendar cell lookup)
    const rowsByDate = new Map<string, ReportTaskRow[]>();
    allRows.forEach((r) => {
      const list = rowsByDate.get(r.dateKey);
      if (list) list.push(r);
      else rowsByDate.set(r.dateKey, [r]);
    });

    const expensesByDate = new Map<string, ReportExpenseRow[]>();
    allExpenses.forEach((e) => {
      const list = expensesByDate.get(e.dateKey);
      if (list) list.push(e);
      else expensesByDate.set(e.dateKey, [e]);
    });

    const allDateKeys = new Set<string>([...rowsByDate.keys(), ...expensesByDate.keys()]);
    const dailySummaries: Record<string, DailyReportSummary> = {};

    allDateKeys.forEach((dateKey) => {
      const dayRows = rowsByDate.get(dateKey) || [];
      const dayExpenses = expensesByDate.get(dateKey) || [];

      // Count unique tasks per day for task KPIs
      const uniqueTasks = new Map<string, ReportTaskRow>();
      const employeeIds = new Set<string>();
      dayRows.forEach((r) => {
        if (!uniqueTasks.has(r.taskId)) uniqueTasks.set(r.taskId, r);
        if (r.userId) employeeIds.add(r.userId);
      });

      const taskList = Array.from(uniqueTasks.values());
      const completedCount = taskList.filter((t) => t.rawStatus === 'completed').length;
      const inProgressCount = taskList.filter((t) => t.rawStatus === 'in_progress').length;
      const pendingApprovalCount = taskList.filter((t) => t.rawStatus === 'pending_approval').length;
      const notStartedCount = taskList.filter((t) => t.rawStatus === 'not_started' || t.rawStatus === 'pending').length;
      const rejectedCount = taskList.filter((t) => t.rawStatus === 'rejected').length;
      const overdueCount = taskList.filter((t) => t.isOverdue).length;
      const avgCompletionPercentage =
        taskList.length > 0
          ? taskList.reduce((acc, t) => acc + t.completionPercentage, 0) / taskList.length
          : 0;

      const totalExpenseAmount = dayExpenses.reduce((sum, e) => sum + e.amount, 0);
      const approvedExpenseAmount = dayExpenses
        .filter((e) => e.status === 'approved')
        .reduce((sum, e) => sum + e.amount, 0);
      const pendingExpenseCount = dayExpenses.filter((e) => e.status === 'pending').length;

      const parsedDate = new Date(`${dateKey}T12:00:00`);
      dailySummaries[dateKey] = {
        dateKey,
        dateLabel: Number.isNaN(parsedDate.getTime())
          ? dateKey
          : format(parsedDate, 'EEEE, dd MMMM yyyy'),
        rows: dayRows,
        expenses: dayExpenses,
        uniqueTaskCount: taskList.length,
        completedCount,
        inProgressCount,
        pendingApprovalCount,
        notStartedCount,
        rejectedCount,
        overdueCount,
        avgCompletionPercentage,
        totalExpenseAmount,
        approvedExpenseAmount,
        pendingExpenseCount,
        activeEmployeesCount: employeeIds.size,
      };
    });

    // Scope active preset range rows & expenses
    const fromKey = format(dateRange.from, 'yyyy-MM-dd');
    const toKey = format(dateRange.to, 'yyyy-MM-dd');

    const rangeRows = allRows.filter((r) => r.dateKey >= fromKey && r.dateKey <= toKey);
    const rangeExpenses = allExpenses.filter((e) => e.dateKey >= fromKey && e.dateKey <= toKey);

    // Unique tasks in the selected preset range for accurate top-level analytics
    const uniqueRangeTasksMap = new Map<string, ReportTaskRow>();
    const activeRangeUsers = new Set<string>();
    rangeRows.forEach((r) => {
      if (!uniqueRangeTasksMap.has(r.taskId)) uniqueRangeTasksMap.set(r.taskId, r);
      if (r.userId) activeRangeUsers.add(r.userId);
    });
    const uniqueRangeTasks = Array.from(uniqueRangeTasksMap.values());

    const byPriority: { [key: string]: number } = {};
    const byStatus: { [key: string]: number } = {};
    uniqueRangeTasks.forEach((t) => {
      const pKey = t.priority.toLowerCase();
      byPriority[pKey] = (byPriority[pKey] || 0) + 1;
      byStatus[t.rawStatus] = (byStatus[t.rawStatus] || 0) + 1;
    });

    const totalTasks = uniqueRangeTasks.length;
    const completedCount = uniqueRangeTasks.filter((t) => t.rawStatus === 'completed').length;
    const inProgressCount = uniqueRangeTasks.filter((t) => t.rawStatus === 'in_progress').length;
    const pendingApprovalCount = uniqueRangeTasks.filter((t) => t.rawStatus === 'pending_approval').length;
    const notStartedCount = uniqueRangeTasks.filter((t) => t.rawStatus === 'not_started').length;
    const pendingCount = uniqueRangeTasks.filter((t) => t.rawStatus === 'pending').length;
    const rejectedCount = uniqueRangeTasks.filter((t) => t.rawStatus === 'rejected').length;
    const overdueCount = uniqueRangeTasks.filter((t) => t.isOverdue).length;
    const avgProgressPercentage =
      totalTasks > 0
        ? uniqueRangeTasks.reduce((acc, t) => acc + t.completionPercentage, 0) / totalTasks
        : 0;

    // Expenses analytics for active range
    const categoryMap = new Map<string, number>();
    let totalExpenseAmount = 0;
    let approvedExpenseAmount = 0;
    let pendingExpenseCount = 0;
    let rejectedExpenseCount = 0;

    rangeExpenses.forEach((exp) => {
      totalExpenseAmount += exp.amount;
      if (exp.status === 'approved') approvedExpenseAmount += exp.amount;
      if (exp.status === 'pending') pendingExpenseCount++;
      if (exp.status === 'rejected') rejectedExpenseCount++;
      categoryMap.set(exp.category, (categoryMap.get(exp.category) || 0) + exp.amount);
    });

    // Inventory analytics
    const items = rawDataset.inventoryItems;
    const lowStock = items.filter((item) => {
      const totalStock =
        item.stock_levels?.reduce((sum: number, l: any) => sum + (l.current_quantity || 0), 0) || 0;
      return totalStock <= (item.reorder_level || 0);
    }).length;
    const totalValue = items.reduce((sum: number, item: any) => {
      const stock =
        item.stock_levels?.reduce((s: number, l: any) => s + (l.current_quantity || 0), 0) || 0;
      return sum + stock * (item.unit_price || 0);
    }, 0);

    // User analytics
    const byRole: { [key: string]: number } = {};
    roleMap.forEach((role) => {
      byRole[role] = (byRole[role] || 0) + 1;
    });

    // Per-employee rollup within selected preset range
    const empMap = new Map<string, EmployeeReportSummary & { pctSum: number }>();
    rangeRows.forEach((row) => {
      if (!row.userId) return;
      const existing = empMap.get(row.userId);
      if (!existing) {
        empMap.set(row.userId, {
          userId: row.userId,
          name: row.name,
          email: row.email,
          role: row.role,
          department: row.department,
          superiorName: row.superiorName,
          totalTasks: 1,
          completedTasks: row.rawStatus === 'completed' ? 1 : 0,
          inProgressTasks: row.rawStatus === 'in_progress' ? 1 : 0,
          pendingApprovalTasks: row.rawStatus === 'pending_approval' ? 1 : 0,
          avgCompletionPercentage: row.completionPercentage,
          pctSum: row.completionPercentage,
        });
      } else {
        existing.totalTasks += 1;
        if (row.rawStatus === 'completed') existing.completedTasks += 1;
        if (row.rawStatus === 'in_progress') existing.inProgressTasks += 1;
        if (row.rawStatus === 'pending_approval') existing.pendingApprovalTasks += 1;
        existing.pctSum += row.completionPercentage;
        existing.avgCompletionPercentage = existing.pctSum / existing.totalTasks;
      }
    });

    const employeeSummaries: EmployeeReportSummary[] = Array.from(empMap.values())
      .map(({ pctSum: _ignored, ...rest }) => rest)
      .sort((a, b) => b.totalTasks - a.totalTasks || b.avgCompletionPercentage - a.avgCompletionPercentage);

    // 12-Month Rollup for the visible year (great for This Year / Last Year calendar overview)
    const targetYear = visibleMonth.getFullYear();
    const monthlyRollups: MonthlyRollup[] = Array.from({ length: 12 }, (_, mIdx) => {
      const mDate = new Date(targetYear, mIdx, 1);
      const monthKey = format(mDate, 'yyyy-MM');
      const monthDays = Object.values(dailySummaries).filter((d) => d.dateKey.startsWith(monthKey));
      const mTasks = monthDays.reduce((s, d) => s + d.uniqueTaskCount, 0);
      const mCompleted = monthDays.reduce((s, d) => s + d.completedCount, 0);
      const mInProgress = monthDays.reduce((s, d) => s + d.inProgressCount, 0);
      const mPendingApproval = monthDays.reduce((s, d) => s + d.pendingApprovalCount, 0);
      const mExpenses = monthDays.reduce((s, d) => s + d.totalExpenseAmount, 0);
      const weightedPct =
        mTasks > 0
          ? monthDays.reduce((s, d) => s + d.avgCompletionPercentage * d.uniqueTaskCount, 0) / mTasks
          : 0;

      return {
        monthIndex: mIdx,
        monthKey,
        monthLabel: format(mDate, 'MMMM'),
        totalTasks: mTasks,
        completedTasks: mCompleted,
        inProgressTasks: mInProgress,
        pendingApprovalTasks: mPendingApproval,
        avgCompletionPercentage: weightedPct,
        totalExpenses: mExpenses,
        activeDaysCount: monthDays.filter((d) => d.uniqueTaskCount > 0 || d.expenses.length > 0).length,
      };
    });

    const directory = rawDataset.profiles
      .map((p) => ({
        id: p.id,
        full_name: p.full_name,
        email: p.email,
        role: roleMap.get(p.id) || 'employee',
      }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name));

    const analytics: AnalyticsData = {
      tasks: {
        total: totalTasks,
        completed: completedCount,
        pending: pendingCount + notStartedCount,
        pendingApproval: pendingApprovalCount,
        notStarted: notStartedCount,
        inProgress: inProgressCount,
        rejected: rejectedCount,
        overdue: overdueCount,
        byPriority,
        byStatus,
        completionRate: totalTasks > 0 ? (completedCount / totalTasks) * 100 : 0,
        avgProgressPercentage,
      },
      expenses: {
        total: totalExpenseAmount,
        approved: approvedExpenseAmount,
        pending: pendingExpenseCount,
        rejected: rejectedExpenseCount,
        byCategory: Array.from(categoryMap.entries()).map(([category, amount]) => ({
          category,
          amount,
        })),
        avgAmount: rangeExpenses.length ? totalExpenseAmount / rangeExpenses.length : 0,
      },
      inventory: {
        totalItems: items.length,
        lowStock,
        totalValue,
        movements: rawDataset.inventoryMovements.length,
        alerts: rawDataset.inventoryAlerts.length,
      },
      users: {
        total: rawDataset.profiles.length,
        active: activeRangeUsers.size,
        byRole,
      },
    };

    return {
      analytics,
      rangeRows,
      allRows,
      rangeExpenses,
      dailySummaries,
      monthlyRollups,
      employeeSummaries,
      directory,
    };
  }, [rawDataset, dateRange.from, dateRange.to, visibleMonth, filters?.roleFilter, filters?.employeeFilter, filters?.statusFilter]);

  return {
    ...computed,
    dateRange,
    isLoading,
    isFetching,
    refetch,
  };
};
