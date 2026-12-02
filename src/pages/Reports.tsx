import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  format,
  isSameMonth,
  isToday,
  isWithinInterval,
  startOfDay,
  endOfDay,
} from 'date-fns';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  Mail,
  CheckCircle2,
  Clock,
  AlertCircle,
  DollarSign,
  Users,
  BarChart3,
  Package,
  Filter,
  Eye,
  X,
  LayoutGrid,
  CalendarDays,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import Layout from '@/components/Layout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ReportsSkeleton } from '@/components/skeletons/ReportsSkeleton';
import { ReportEmailDialog } from '@/components/ReportEmailDialog';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionContext';
import {
  useReports,
  REPORT_PRESETS,
  ReportPreset,
  DailyReportSummary,
  ReportTaskRow,
  getPresetDateRange,
} from '@/hooks/useReports';
import {
  ReportExportPayload,
  buildPayloadFromDailySummary,
  downloadReportPDF,
  previewReportPDF,
  downloadGoogleSheetTemplateXlsx,
  downloadGoogleSheetCsv,
} from '@/utils/reportExport';
import Alert from '@/utils/alert';
import { cn } from '@/lib/utils';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const getStatusBadgeClasses = (rawStatus: string): string => {
  switch (rawStatus) {
    case 'completed':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    case 'in_progress':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'pending_approval':
      return 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30';
    case 'rejected':
      return 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30';
    case 'cancelled':
      return 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30';
    default:
      return 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-400/30';
  }
};

const getRoleBadgeClasses = (rawRole: string): string => {
  switch (rawRole) {
    case 'admin':
      return 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30';
    case 'manager':
      return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    case 'supervisor':
      return 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30';
    default:
      return 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30';
  }
};

const Reports = () => {
  const { user, userRole } = useAuth();
  const { hasAccess, loading: permissionsLoading } = usePermissions();
  const navigate = useNavigate();

  // Default preset: This Month (shows active month calendar right away)
  const [preset, setPreset] = useState<ReportPreset>('this_month');
  const [visibleMonth, setVisibleMonth] = useState<Date>(() => startOfMonth(new Date()));
  const [calendarMode, setCalendarMode] = useState<'month' | 'year'>('month');
  const [expandedDateKey, setExpandedDateKey] = useState<string | null>(() =>
    format(new Date(), 'yyyy-MM-dd'),
  );

  // Additional granular filters
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Export & Email modal states
  const [isExporting, setIsExporting] = useState(false);
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [emailPayload, setEmailPayload] = useState<ReportExportPayload | null>(null);
  const [emailReportType, setEmailReportType] = useState<string>('period_report');

  const {
    analytics,
    rangeRows,
    rangeExpenses,
    dailySummaries,
    monthlyRollups,
    employeeSummaries,
    directory,
    dateRange,
    isLoading,
    isFetching,
    refetch,
  } = useReports(preset, visibleMonth, undefined, {
    roleFilter,
    employeeFilter,
    statusFilter,
  });

  useEffect(() => {
    if (user && !permissionsLoading && !hasAccess('reports')) {
      Alert.error('Access Denied', 'You do not have permission to access Reports');
      navigate('/dashboard');
    }
  }, [user, permissionsLoading, hasAccess, navigate]);

  const preparedBy =
    user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email || 'System User';

  // Switch preset and sync calendar view & auto-expand single-day presets
  const handleSelectPreset = (nextPreset: Exclude<ReportPreset, 'custom'>) => {
    setPreset(nextPreset);
    const range = getPresetDateRange(nextPreset);
    setVisibleMonth(startOfMonth(range.from));

    if (nextPreset === 'today' || nextPreset === 'yesterday') {
      setCalendarMode('month');
      setExpandedDateKey(format(range.from, 'yyyy-MM-dd'));
    } else if (nextPreset === 'this_year' || nextPreset === 'last_year') {
      setCalendarMode('year');
      setExpandedDateKey(null);
    } else {
      setCalendarMode('month');
      // If today falls within the preset range, expand today; otherwise expand first day with data or null
      const todayKey = format(new Date(), 'yyyy-MM-dd');
      const withinToday = isWithinInterval(new Date(), { start: range.from, end: range.to });
      setExpandedDateKey(withinToday ? todayKey : null);
    }
  };

  // Build calendar weeks (Monday -> Sunday) for the visible month
  const calendarWeeks = useMemo(() => {
    const monthStart = startOfMonth(visibleMonth);
    const monthEnd = endOfMonth(visibleMonth);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
    const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
    const days = eachDayOfInterval({ start: gridStart, end: gridEnd });

    const weeks: Date[][] = [];
    for (let i = 0; i < days.length; i += 7) {
      weeks.push(days.slice(i, i + 7));
    }
    return weeks;
  }, [visibleMonth]);

  // Helper: build empty daily summary if a clicked date has 0 tasks/expenses
  const getOrCreateDailySummary = (dateKey: string): DailyReportSummary => {
    if (dailySummaries[dateKey]) return dailySummaries[dateKey];
    const parsed = new Date(`${dateKey}T12:00:00`);
    return {
      dateKey,
      dateLabel: Number.isNaN(parsed.getTime())
        ? dateKey
        : format(parsed, 'EEEE, dd MMMM yyyy'),
      rows: [],
      expenses: [],
      uniqueTaskCount: 0,
      completedCount: 0,
      inProgressCount: 0,
      pendingApprovalCount: 0,
      notStartedCount: 0,
      rejectedCount: 0,
      overdueCount: 0,
      avgCompletionPercentage: 0,
      totalExpenseAmount: 0,
      approvedExpenseAmount: 0,
      pendingExpenseCount: 0,
      activeEmployeesCount: 0,
    };
  };

  // Full period export payload
  const buildPeriodExportPayload = (): ReportExportPayload => ({
    title: `Overall Summary Report — ${dateRange.label}`,
    dateRangeLabel: dateRange.label,
    filePrefix: `DesignAsia_Report_${preset}_${format(dateRange.from, 'yyyyMMdd')}`,
    preparedBy,
    rows: filteredRangeRows,
    expenses: rangeExpenses,
    summary: {
      totalTasks: analytics.tasks.total,
      completedTasks: analytics.tasks.completed,
      inProgressTasks: analytics.tasks.inProgress,
      pendingApprovalTasks: analytics.tasks.pendingApproval,
      notStartedTasks: analytics.tasks.notStarted + analytics.tasks.pending,
      overdueTasks: analytics.tasks.overdue,
      completionRate: analytics.tasks.completionRate,
      avgProgressPercentage: analytics.tasks.avgProgressPercentage,
      totalExpenses: analytics.expenses.total,
      approvedExpenses: analytics.expenses.approved,
    },
    employeeSummaries,
    inventory: analytics.inventory,
  });

  // Search-filtered rows for the period report table
  const filteredRangeRows = useMemo(() => {
    if (!searchTerm.trim()) return rangeRows;
    const q = searchTerm.toLowerCase();
    return rangeRows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.role.toLowerCase().includes(q) ||
        r.taskTitle.toLowerCase().includes(q) ||
        r.taskCode.toLowerCase().includes(q) ||
        r.taskStatus.toLowerCase().includes(q) ||
        r.superiorName.toLowerCase().includes(q),
    );
  }, [rangeRows, searchTerm]);

  // Action Handlers
  const handleDownloadPdf = async (payload: ReportExportPayload) => {
    setIsExporting(true);
    try {
      const file = await downloadReportPDF(payload);
      Alert.success('PDF Downloaded', `${file} saved successfully.`);
    } catch (err: any) {
      console.error(err);
      Alert.error('Export Failed', err?.message || 'Failed to generate PDF report.');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePreviewPdf = async (payload: ReportExportPayload) => {
    setIsExporting(true);
    try {
      await previewReportPDF(payload);
    } catch (err: any) {
      console.error(err);
      Alert.error('Preview Failed', err?.message || 'Could not preview PDF report.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadGoogleSheet = async (payload: ReportExportPayload) => {
    setIsExporting(true);
    try {
      const file = await downloadGoogleSheetTemplateXlsx(payload);
      Alert.success(
        'Google Sheet Template Downloaded',
        `${file} is ready to open directly in Google Sheets or Excel.`,
      );
    } catch (err: any) {
      console.error(err);
      Alert.error('Export Failed', err?.message || 'Failed to generate Google Sheet template.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadCsv = (payload: ReportExportPayload) => {
    try {
      const file = downloadGoogleSheetCsv(payload);
      Alert.success('CSV Downloaded', `${file} exported in Google Sheets template format.`);
    } catch (err: any) {
      console.error(err);
      Alert.error('Export Failed', err?.message || 'Failed to export CSV.');
    }
  };

  const handleOpenEmailModal = (payload: ReportExportPayload, type: string) => {
    setEmailPayload(payload);
    setEmailReportType(type);
    setEmailDialogOpen(true);
  };

  const handleDateCellClick = (day: Date) => {
    const key = format(day, 'yyyy-MM-dd');
    if (!isSameMonth(day, visibleMonth)) {
      setVisibleMonth(startOfMonth(day));
    }
    setExpandedDateKey((prev) => (prev === key ? null : key));
  };

  const renderTemplateRowsTable = (rows: ReportTaskRow[], emptyMessage: string) => (
    <div className="rounded-xl border border-border overflow-x-auto bg-card">
      <Table>
        <TableHeader>
          <TableRow className="bg-surface-container/60 hover:bg-surface-container/60">
            <TableHead className="font-bold whitespace-nowrap">Task Creation Date</TableHead>
            <TableHead className="font-bold whitespace-nowrap">Role</TableHead>
            <TableHead className="font-bold whitespace-nowrap">Name</TableHead>
            <TableHead className="font-bold whitespace-nowrap text-center">Task Completion %</TableHead>
            <TableHead className="font-bold whitespace-nowrap text-center">Task Status</TableHead>
            <TableHead className="font-bold whitespace-nowrap">Task Details</TableHead>
            <TableHead className="font-bold whitespace-nowrap">Assigned Superior</TableHead>
            <TableHead className="font-bold whitespace-nowrap">Due Date</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                <CalendarDays className="h-8 w-8 mx-auto mb-2 opacity-30" />
                <p className="text-sm font-medium">{emptyMessage}</p>
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.rowId} className="hover:bg-surface-container/30">
                <TableCell className="font-mono text-xs whitespace-nowrap">
                  <div>{row.taskCreationDate}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {row.taskCreationDateTime.split(' ')[1] || ''}
                  </div>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <Badge variant="outline" className={cn('text-[11px] font-semibold', getRoleBadgeClasses(row.rawRole))}>
                    {row.role}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <div className="font-semibold text-sm text-foreground">{row.name}</div>
                  {row.department && row.department !== '-' && (
                    <div className="text-[11px] text-muted-foreground">{row.department}</div>
                  )}
                </TableCell>
                <TableCell className="min-w-[130px]">
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-xs font-bold text-foreground">{row.completionPercentage}%</span>
                    <Progress value={row.completionPercentage} className="h-1.5 w-20" />
                  </div>
                </TableCell>
                <TableCell className="text-center whitespace-nowrap">
                  <div className="inline-flex flex-col items-center gap-1">
                    <Badge
                      variant="outline"
                      className={cn('text-[11px] font-semibold', getStatusBadgeClasses(row.rawStatus))}
                    >
                      {row.taskStatus}
                    </Badge>
                    {row.isOverdue && (
                      <Badge variant="destructive" className="text-[9px] px-1.5 py-0">
                        Overdue
                      </Badge>
                    )}
                  </div>
                </TableCell>
                <TableCell className="min-w-[200px]">
                  <button
                    type="button"
                    onClick={() => navigate(`/tasks?taskId=${row.taskId}`)}
                    className="text-left group"
                  >
                    <div className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors line-clamp-1">
                      {row.taskTitle}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mt-0.5">
                      <span className="font-mono">{row.taskCode}</span>
                      <span>•</span>
                      <span>{row.priority}</span>
                      {row.jobNumber !== '-' && (
                        <>
                          <span>•</span>
                          <span>Job {row.jobNumber}</span>
                        </>
                      )}
                    </div>
                  </button>
                </TableCell>
                <TableCell className="whitespace-nowrap text-xs">
                  {row.superiorName === 'Unassigned' ? (
                    <Badge variant="outline" className="text-[10px] border-amber-400/50 text-amber-700 dark:text-amber-300 bg-amber-500/10">
                      Unassigned
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground font-medium">{row.superiorName}</span>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap text-xs font-mono text-muted-foreground">
                  {row.dueDate}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );

  const renderExpandedDailyPanel = (dateKey: string) => {
    const day = getOrCreateDailySummary(dateKey);
    const dayPayload = buildPayloadFromDailySummary(day, preparedBy);
    const dayCompletionRate =
      day.uniqueTaskCount > 0 ? (day.completedCount / day.uniqueTaskCount) * 100 : 0;

    return (
      <div
        key={`expanded-${dateKey}`}
        className="col-span-7 my-2 rounded-2xl border-2 border-primary/35 bg-gradient-to-b from-primary-container/20 via-card to-card shadow-lg overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200"
      >
        {/* Daily Expanded Header Bar */}
        <div className="p-4 sm:p-5 bg-surface-container/60 border-b border-border/80 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-primary text-primary-foreground flex flex-col items-center justify-center shrink-0 shadow-sm">
              <span className="text-[10px] font-bold uppercase leading-none">
                {format(new Date(`${dateKey}T12:00:00`), 'MMM')}
              </span>
              <span className="text-lg font-extrabold leading-tight">
                {format(new Date(`${dateKey}T12:00:00`), 'dd')}
              </span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-foreground">
                  Overall Full Summary — {day.dateLabel}
                </h3>
                {dateKey === format(new Date(), 'yyyy-MM-dd') && (
                  <Badge className="bg-primary text-primary-foreground text-[10px]">Today</Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {day.uniqueTaskCount} task{day.uniqueTaskCount !== 1 ? 's' : ''} •{' '}
                {day.activeEmployeesCount} team member{day.activeEmployeesCount !== 1 ? 's' : ''} •{' '}
                {day.expenses.length} expense transaction{day.expenses.length !== 1 ? 's' : ''}
              </p>
            </div>
          </div>

          {/* Direct Download & In-System Email Actions for THIS Day */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={isExporting}
              onClick={() => handlePreviewPdf(dayPayload)}
              className="gap-1.5 text-xs"
            >
              <Eye className="h-3.5 w-3.5" />
              View PDF
            </Button>
            <Button
              size="sm"
              variant="default"
              disabled={isExporting}
              onClick={() => handleDownloadPdf(dayPayload)}
              className="gap-1.5 text-xs"
            >
              <FileText className="h-3.5 w-3.5" />
              Download PDF
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={isExporting}
              onClick={() => handleDownloadGoogleSheet(dayPayload)}
              className="gap-1.5 text-xs border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Google Sheet (.xlsx)
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleDownloadCsv(dayPayload)}
              className="gap-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => handleOpenEmailModal(dayPayload, 'daily_report')}
              className="gap-1.5 text-xs bg-primary/15 text-primary hover:bg-primary/25 border border-primary/25"
            >
              <Mail className="h-3.5 w-3.5" />
              Email Report
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 rounded-full"
              onClick={() => setExpandedDateKey(null)}
              aria-label="Collapse day summary"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Daily KPI Cards */}
        <div className="p-4 sm:p-5 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3 rounded-xl bg-surface-container/50 border border-border/70">
              <div className="text-[11px] font-semibold text-muted-foreground uppercase">Total Tasks</div>
              <div className="text-2xl font-bold text-foreground mt-1">{day.uniqueTaskCount}</div>
              <div className="text-[11px] text-muted-foreground">{day.rows.length} record(s)</div>
            </div>

            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase">Completed</div>
              <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                {day.completedCount}
              </div>
              <div className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                {dayCompletionRate.toFixed(1)}% done
              </div>
            </div>

            <div className="p-3 rounded-xl bg-primary-container/40 border border-primary/20">
              <div className="text-[11px] font-semibold text-primary uppercase">Avg Progress %</div>
              <div className="text-2xl font-bold text-primary mt-1">
                {day.avgCompletionPercentage.toFixed(0)}%
              </div>
              <Progress value={day.avgCompletionPercentage} className="h-1.5 mt-1.5" />
            </div>

            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
              <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 uppercase">In Progress</div>
              <div className="text-2xl font-bold text-amber-700 dark:text-amber-300 mt-1">
                {day.inProgressCount}
              </div>
              <div className="text-[11px] text-amber-700/80 dark:text-amber-300/80">
                {day.notStartedCount} not started
              </div>
            </div>

            <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/20">
              <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 uppercase">Pending Approval</div>
              <div className="text-2xl font-bold text-indigo-700 dark:text-indigo-300 mt-1">
                {day.pendingApprovalCount}
              </div>
              <div className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                {day.overdueCount} overdue
              </div>
            </div>

            <div className="p-3 rounded-xl bg-surface-container/50 border border-border/70">
              <div className="text-[11px] font-semibold text-muted-foreground uppercase">Daily Expenses</div>
              <div className="text-lg font-bold text-foreground mt-1 truncate">
                LKR {day.totalExpenseAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {day.pendingExpenseCount} pending
              </div>
            </div>
          </div>

          {/* Daily Task Template Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-primary" />
                Daily Task Breakdown (Google Sheet &amp; PDF Template Preview)
              </h4>
              <Badge variant="outline" className="text-xs">
                {day.rows.length} row{day.rows.length !== 1 ? 's' : ''}
              </Badge>
            </div>
            {renderTemplateRowsTable(
              day.rows,
              `No tasks were created on ${day.dateLabel}.`,
            )}
          </div>

          {/* Daily Expenses List (if any) */}
          {day.expenses.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                <DollarSign className="h-4 w-4 text-emerald-600" />
                Daily Petty Cash &amp; Expenses ({day.expenses.length})
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {day.expenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="p-3 rounded-xl border border-border bg-surface-container/30 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{exp.category}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {exp.employeeName} ({exp.employeeRole}) • {exp.description}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-bold text-foreground">
                        LKR {exp.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </div>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {exp.status}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  if (isLoading) {
    return <ReportsSkeleton />;
  }

  const periodPayload = buildPeriodExportPayload();

  return (
    <Layout>
      <div className="space-y-5 sm:space-y-6 pb-8">
        {/* Top Hero Header & Primary Export / Email Actions */}
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 bg-card p-5 sm:p-6 rounded-2xl border border-border/80 shadow-sm">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Calendar Reports &amp; Analytics
              </h1>
              <Badge variant="outline" className="bg-primary-container/50 text-primary border-primary/30 text-xs">
                {dateRange.label}
              </Badge>
              {userRole === 'supervisor' && (
                <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30 text-xs gap-1">
                  <ShieldCheck className="h-3 w-3" />
                  Superior Team Scope
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Click any date on the calendar to automatically expand its full overall summary, download PDF / Google Sheet templates, or dispatch via noreply email.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refetch()}
              disabled={isFetching}
              className="gap-1.5"
            >
              <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={isExporting}
              onClick={() => handleDownloadPdf(periodPayload)}
              className="gap-1.5"
            >
              <FileText className="h-4 w-4" />
              Download PDF
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={isExporting}
              onClick={() => handleDownloadGoogleSheet(periodPayload)}
              className="gap-1.5 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Google Sheet (.xlsx)
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleDownloadCsv(periodPayload)}
              className="gap-1.5"
            >
              <Download className="h-4 w-4" />
              CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleOpenEmailModal(periodPayload, `preset_${preset}`)}
              className="gap-1.5 bg-primary/15 text-primary hover:bg-primary/25 border border-primary/25 font-semibold"
            >
              <Mail className="h-4 w-4" />
              Email Report (PDF)
            </Button>
          </div>
        </div>

        {/* Default Presets & Filter Toolbar */}
        <Card className="border-border/80 shadow-sm">
          <CardContent className="p-4 sm:p-5 space-y-4">
            {/* 8 Default Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <CalendarIcon className="h-3.5 w-3.5 text-primary" />
                  Default Report Presets
                </span>
                <div className="inline-flex items-center rounded-lg border border-border bg-surface-container/50 p-0.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={calendarMode === 'month' ? 'default' : 'ghost'}
                    className="h-7 px-2.5 text-xs gap-1.5"
                    onClick={() => setCalendarMode('month')}
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    Month View
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={calendarMode === 'year' ? 'default' : 'ghost'}
                    className="h-7 px-2.5 text-xs gap-1.5"
                    onClick={() => setCalendarMode('year')}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Year View
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {REPORT_PRESETS.map((p) => {
                  const active = preset === p.key;
                  return (
                    <Button
                      key={p.key}
                      type="button"
                      size="sm"
                      variant={active ? 'default' : 'outline'}
                      onClick={() => handleSelectPreset(p.key)}
                      className={cn(
                        'rounded-full text-xs font-semibold transition-all',
                        active
                          ? 'shadow-sm'
                          : 'bg-background hover:bg-primary/10 hover:text-primary hover:border-primary/40',
                      )}
                    >
                      {p.label}
                    </Button>
                  );
                })}
              </div>
            </div>

            {/* Granular Filters Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-border/60">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <Filter className="h-3 w-3" /> Filter by Role
                </label>
                <Select value={roleFilter} onValueChange={setRoleFilter}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All Roles" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Roles</SelectItem>
                    <SelectItem value="employee">Employee</SelectItem>
                    <SelectItem value="supervisor">Supervisor</SelectItem>
                    <SelectItem value="manager">Manager</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Filter by Team Member
                </label>
                <Select value={employeeFilter} onValueChange={setEmployeeFilter}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All Team Members" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Team Members</SelectItem>
                    {directory.map((member) => (
                      <SelectItem key={member.id} value={member.id}>
                        {member.full_name} ({member.role})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Filter by Task Status
                </label>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All Statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                    <SelectItem value="pending_approval">Pending Approval</SelectItem>
                    <SelectItem value="in_progress">In Progress</SelectItem>
                    <SelectItem value="not_started">Not Started</SelectItem>
                    <SelectItem value="rejected">Rejected</SelectItem>
                    <SelectItem value="overdue">Overdue</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Quick Search Report Rows
                </label>
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Name, task title, code, superior..."
                  className="h-9 text-xs"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Period Executive KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="border-l-4 border-l-primary shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center justify-between">
                <span>Task Completion</span>
                <BarChart3 className="h-4 w-4 text-primary" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline justify-between mb-1.5">
                <div className="text-2xl sm:text-3xl font-bold">
                  {analytics.tasks.completionRate.toFixed(1)}%
                </div>
                <span className="text-xs font-semibold text-primary">
                  Avg {analytics.tasks.avgProgressPercentage.toFixed(0)}% progress
                </span>
              </div>
              <Progress value={analytics.tasks.completionRate} className="h-2" />
              <p className="text-xs text-muted-foreground mt-2">
                {analytics.tasks.completed} completed of {analytics.tasks.total} total tasks
              </p>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-indigo-500 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center justify-between">
                <span>Active &amp; Approvals</span>
                <Clock className="h-4 w-4 text-indigo-500" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl sm:text-3xl font-bold mb-1">
                {analytics.tasks.inProgress}{' '}
                <span className="text-base font-medium text-muted-foreground">in progress</span>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                <Badge variant="outline" className="text-[10px] bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30">
                  {analytics.tasks.pendingApproval} Pending Approval
                </Badge>
                {analytics.tasks.overdue > 0 && (
                  <Badge variant="destructive" className="text-[10px]">
                    {analytics.tasks.overdue} Overdue
                  </Badge>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-emerald-500 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center justify-between">
                <span>Period Expenses</span>
                <DollarSign className="h-4 w-4 text-emerald-600" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl sm:text-3xl font-bold mb-1">
                LKR {analytics.expenses.total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <p className="text-xs text-muted-foreground">
                Approved: LKR {analytics.expenses.approved.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </p>
              <p className="text-xs text-muted-foreground">
                {analytics.expenses.pending} pending • {analytics.expenses.rejected} rejected
              </p>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-amber-500 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center justify-between">
                <span>Team &amp; Inventory</span>
                <Users className="h-4 w-4 text-amber-600" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl sm:text-3xl font-bold mb-1">
                {analytics.users.active}{' '}
                <span className="text-sm font-normal text-muted-foreground">/ {analytics.users.total} staff</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Inventory: LKR {analytics.inventory.totalValue.toLocaleString('en-US', { minimumFractionDigits: 0 })}
              </p>
              <p className="text-xs text-destructive">
                {analytics.inventory.lowStock} low stock item(s)
              </p>
            </CardContent>
          </Card>
        </div>

        {/* FULL-PAGE INTERACTIVE CALENDAR VIEW */}
        <Card className="border-border/80 shadow-md overflow-hidden">
          <CardHeader className="bg-surface-container/50 border-b border-border/70 pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-xl flex items-center gap-2">
                  <CalendarIcon className="h-5 w-5 text-primary" />
                  {calendarMode === 'year'
                    ? `${visibleMonth.getFullYear()} Annual Reporting Calendar`
                    : `${format(visibleMonth, 'MMMM yyyy')} Reporting Calendar`}
                </CardTitle>
                <CardDescription className="mt-0.5">
                  {calendarMode === 'year'
                    ? 'Click any month card to open its full daily calendar and inspect daily reports.'
                    : 'Click any date cell below to automatically expand that day’s Overall Full Summary & export options.'}
                </CardDescription>
              </div>

              {/* Calendar Month/Year Navigation */}
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9"
                  onClick={() =>
                    setVisibleMonth((prev) =>
                      calendarMode === 'year'
                        ? new Date(prev.getFullYear() - 1, 0, 1)
                        : subMonths(prev, 1),
                    )
                  }
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 px-3 font-semibold"
                  onClick={() => {
                    const now = new Date();
                    setVisibleMonth(startOfMonth(now));
                    setCalendarMode('month');
                    setExpandedDateKey(format(now, 'yyyy-MM-dd'));
                  }}
                >
                  Today
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9"
                  onClick={() =>
                    setVisibleMonth((prev) =>
                      calendarMode === 'year'
                        ? new Date(prev.getFullYear() + 1, 0, 1)
                        : addMonths(prev, 1),
                    )
                  }
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Calendar Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Completed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> In Progress
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" /> Pending Approval
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Overdue / Rejected
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-primary/20 border border-primary/40" /> Active Preset Range
              </span>
            </div>
          </CardHeader>

          <CardContent className="p-3 sm:p-5">
            {calendarMode === 'year' ? (
              /* 12-Month Year Calendar Grid */
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {monthlyRollups.map((m) => {
                  const isCurrentMonth =
                    visibleMonth.getFullYear() === new Date().getFullYear() &&
                    m.monthIndex === new Date().getMonth();
                  return (
                    <button
                      key={m.monthKey}
                      type="button"
                      onClick={() => {
                        setVisibleMonth(new Date(visibleMonth.getFullYear(), m.monthIndex, 1));
                        setCalendarMode('month');
                      }}
                      className={cn(
                        'text-left p-4 rounded-2xl border transition-all hover:shadow-md hover:border-primary/50 bg-card group',
                        isCurrentMonth ? 'border-primary/60 ring-1 ring-primary/20' : 'border-border',
                      )}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <span className="font-bold text-base text-foreground group-hover:text-primary transition-colors">
                          {m.monthLabel}
                        </span>
                        <Badge variant={m.totalTasks > 0 ? 'default' : 'secondary'} className="text-[11px]">
                          {m.totalTasks} tasks
                        </Badge>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Avg Progress</span>
                          <span className="font-bold">{m.avgCompletionPercentage.toFixed(0)}%</span>
                        </div>
                        <Progress value={m.avgCompletionPercentage} className="h-1.5" />

                        <div className="grid grid-cols-3 gap-1 pt-2 text-[11px] text-center">
                          <div className="rounded-lg bg-emerald-500/10 py-1 text-emerald-700 dark:text-emerald-300 font-semibold">
                            {m.completedTasks} Done
                          </div>
                          <div className="rounded-lg bg-amber-500/10 py-1 text-amber-700 dark:text-amber-300 font-semibold">
                            {m.inProgressTasks} Active
                          </div>
                          <div className="rounded-lg bg-indigo-500/10 py-1 text-indigo-700 dark:text-indigo-300 font-semibold">
                            {m.pendingApprovalTasks} Rev
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-2 border-t border-border/60">
                          <span>{m.activeDaysCount} active day(s)</span>
                          <span className="font-semibold text-foreground">
                            LKR {m.totalExpenses.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              /* Full-Width Month Calendar Grid with Inline Week-Row Expansion */
              <div className="space-y-1.5">
                {/* Weekday Header */}
                <div className="grid grid-cols-7 gap-1.5 sm:gap-2 pb-1">
                  {WEEKDAYS.map((dayName) => (
                    <div
                      key={dayName}
                      className="text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground py-1.5 rounded-lg bg-surface-container/40"
                    >
                      {dayName}
                    </div>
                  ))}
                </div>

                {/* Week Rows */}
                {calendarWeeks.map((week, weekIndex) => {
                  const expandedInThisWeek = week.find(
                    (d) => format(d, 'yyyy-MM-dd') === expandedDateKey,
                  );

                  return (
                    <React.Fragment key={`week-${weekIndex}`}>
                      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                        {week.map((day) => {
                          const dateKey = format(day, 'yyyy-MM-dd');
                          const daySummary = dailySummaries[dateKey];
                          const inMonth = isSameMonth(day, visibleMonth);
                          const today = isToday(day);
                          const isExpanded = expandedDateKey === dateKey;
                          const inPresetRange = isWithinInterval(day, {
                            start: startOfDay(dateRange.from),
                            end: endOfDay(dateRange.to),
                          });

                          const taskCount = daySummary?.uniqueTaskCount || 0;
                          const expenseAmt = daySummary?.totalExpenseAmount || 0;
                          const avgPct = daySummary?.avgCompletionPercentage || 0;

                          return (
                            <button
                              key={dateKey}
                              type="button"
                              onClick={() => handleDateCellClick(day)}
                              className={cn(
                                'relative flex flex-col justify-between text-left rounded-xl sm:rounded-2xl border p-1.5 sm:p-2.5 min-h-[76px] sm:min-h-[112px] transition-all focus:outline-none focus:ring-2 focus:ring-primary/50',
                                !inMonth && 'opacity-45 bg-muted/20',
                                inMonth && !inPresetRange && 'bg-card border-border/70 hover:border-primary/40 hover:bg-surface-container/30',
                                inMonth && inPresetRange && 'bg-primary-container/15 border-primary/25 hover:border-primary/60',
                                isExpanded && 'border-2 border-primary bg-primary-container/30 shadow-md ring-2 ring-primary/20',
                                today && !isExpanded && 'ring-1 ring-primary/60',
                              )}
                            >
                              {/* Top Date Number & Expand Chevron */}
                              <div className="flex items-center justify-between gap-1 w-full">
                                <span
                                  className={cn(
                                    'inline-flex items-center justify-center text-xs sm:text-sm font-bold h-6 w-6 sm:h-7 sm:w-7 rounded-full',
                                    today
                                      ? 'bg-primary text-primary-foreground shadow-sm'
                                      : isExpanded
                                        ? 'bg-primary/20 text-primary'
                                        : 'text-foreground',
                                  )}
                                >
                                  {format(day, 'd')}
                                </span>

                                <div className="flex items-center gap-1">
                                  {taskCount > 0 && (
                                    <span className="text-[10px] sm:text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-primary/15 text-primary">
                                      {taskCount}
                                    </span>
                                  )}
                                  {isExpanded ? (
                                    <ChevronUp className="h-3.5 w-3.5 text-primary hidden sm:block" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/40 hidden sm:block" />
                                  )}
                                </div>
                              </div>

                              {/* Day Activity Indicators */}
                              <div className="w-full space-y-1 mt-1.5">
                                {taskCount > 0 ? (
                                  <>
                                    {/* Mini Status Dots */}
                                    <div className="flex items-center gap-1 flex-wrap">
                                      {daySummary.completedCount > 0 && (
                                        <span
                                          title={`${daySummary.completedCount} Completed`}
                                          className="inline-flex items-center gap-0.5 text-[9px] sm:text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                                        >
                                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                          <span className="hidden md:inline">{daySummary.completedCount}</span>
                                        </span>
                                      )}
                                      {daySummary.inProgressCount > 0 && (
                                        <span
                                          title={`${daySummary.inProgressCount} In Progress`}
                                          className="inline-flex items-center gap-0.5 text-[9px] sm:text-[10px] font-semibold text-amber-700 dark:text-amber-300"
                                        >
                                          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                          <span className="hidden md:inline">{daySummary.inProgressCount}</span>
                                        </span>
                                      )}
                                      {daySummary.pendingApprovalCount > 0 && (
                                        <span
                                          title={`${daySummary.pendingApprovalCount} Pending Approval`}
                                          className="inline-flex items-center gap-0.5 text-[9px] sm:text-[10px] font-semibold text-indigo-700 dark:text-indigo-300"
                                        >
                                          <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
                                          <span className="hidden md:inline">{daySummary.pendingApprovalCount}</span>
                                        </span>
                                      )}
                                      {(daySummary.overdueCount > 0 || daySummary.rejectedCount > 0) && (
                                        <span
                                          title={`${daySummary.overdueCount} Overdue / ${daySummary.rejectedCount} Rejected`}
                                          className="inline-flex items-center gap-0.5 text-[9px] sm:text-[10px] font-semibold text-rose-700 dark:text-rose-300"
                                        >
                                          <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                                          <span className="hidden md:inline">
                                            {daySummary.overdueCount + daySummary.rejectedCount}
                                          </span>
                                        </span>
                                      )}
                                    </div>

                                    {/* Mini Completion % Progress Bar */}
                                    <div className="hidden sm:block space-y-0.5">
                                      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                                        <div
                                          className="h-full rounded-full bg-primary transition-all"
                                          style={{ width: `${Math.min(100, Math.round(avgPct))}%` }}
                                        />
                                      </div>
                                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                                        <span>{Math.round(avgPct)}%</span>
                                        {expenseAmt > 0 && (
                                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold truncate max-w-[65px]">
                                            {expenseAmt >= 1000
                                              ? `${(expenseAmt / 1000).toFixed(1)}k`
                                              : expenseAmt.toFixed(0)}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </>
                                ) : expenseAmt > 0 ? (
                                  <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                                    LKR {expenseAmt.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                                  </div>
                                ) : (
                                  <span className="hidden sm:block text-[10px] text-muted-foreground/40">
                                    —
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* AUTOMATICALLY EXPANDED OVERALL DAILY SUMMARY RIGHT BELOW THIS WEEK */}
                      {expandedInThisWeek && renderExpandedDailyPanel(format(expandedInThisWeek, 'yyyy-MM-dd'))}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Detailed Period Report & Breakdown Tabs */}
        <Tabs defaultValue="template_table" className="w-full">
          <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4 h-auto p-1">
            <TabsTrigger value="template_table" className="text-xs sm:text-sm py-2">
              Report Sheet ({filteredRangeRows.length})
            </TabsTrigger>
            <TabsTrigger value="team_summary" className="text-xs sm:text-sm py-2">
              Team Performance ({employeeSummaries.length})
            </TabsTrigger>
            <TabsTrigger value="expenses" className="text-xs sm:text-sm py-2">
              Expenses ({rangeExpenses.length})
            </TabsTrigger>
            <TabsTrigger value="inventory_users" className="text-xs sm:text-sm py-2">
              Inventory &amp; Roles
            </TabsTrigger>
          </TabsList>

          {/* Tab 1: Period Google Sheet / PDF Template Table */}
          <TabsContent value="template_table" className="space-y-4 mt-4">
            <Card>
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-lg">Full Period Task Report ({dateRange.label})</CardTitle>
                  <CardDescription>
                    Structured in Google Sheet &amp; PDF template format: Task Creation Date | Role | Name | Task Completion % | Task Status
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isExporting}
                    onClick={() => handleDownloadGoogleSheet(periodPayload)}
                    className="gap-1.5 text-xs"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                    Google Sheet (.xlsx)
                  </Button>
                  <Button
                    size="sm"
                    disabled={isExporting}
                    onClick={() => handleDownloadPdf(periodPayload)}
                    className="gap-1.5 text-xs"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    PDF Report
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleOpenEmailModal(periodPayload, `preset_${preset}`)}
                    className="gap-1.5 text-xs"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Email PDF
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {renderTemplateRowsTable(
                  filteredRangeRows,
                  `No task records found for ${dateRange.label} with the active filters.`,
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab 2: Team Performance Summary */}
          <TabsContent value="team_summary" className="space-y-4 mt-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Employee &amp; Superior Performance Summary</CardTitle>
                <CardDescription>
                  Individual completion percentages and assigned Superior oversight for {dateRange.label}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="rounded-xl border border-border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-surface-container/60">
                        <TableHead className="font-bold">Name</TableHead>
                        <TableHead className="font-bold">Role</TableHead>
                        <TableHead className="font-bold">Assigned Superior</TableHead>
                        <TableHead className="font-bold text-center">Total Tasks</TableHead>
                        <TableHead className="font-bold text-center">Completed</TableHead>
                        <TableHead className="font-bold text-center">In Progress</TableHead>
                        <TableHead className="font-bold text-center">Pending Approval</TableHead>
                        <TableHead className="font-bold text-center">Avg Completion %</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {employeeSummaries.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                            No team task activity recorded in this period.
                          </TableCell>
                        </TableRow>
                      ) : (
                        employeeSummaries.map((emp) => (
                          <TableRow key={emp.userId}>
                            <TableCell>
                              <div className="font-semibold text-sm">{emp.name}</div>
                              <div className="text-[11px] text-muted-foreground">{emp.email}</div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className={cn('text-xs', getRoleBadgeClasses(emp.role.toLowerCase()))}>
                                {emp.role}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground font-medium">
                              {emp.superiorName}
                            </TableCell>
                            <TableCell className="text-center font-bold">{emp.totalTasks}</TableCell>
                            <TableCell className="text-center font-semibold text-emerald-600">
                              {emp.completedTasks}
                            </TableCell>
                            <TableCell className="text-center font-semibold text-amber-600">
                              {emp.inProgressTasks}
                            </TableCell>
                            <TableCell className="text-center font-semibold text-indigo-600">
                              {emp.pendingApprovalTasks}
                            </TableCell>
                            <TableCell className="min-w-[140px]">
                              <div className="flex flex-col items-center gap-1">
                                <span className="text-xs font-bold">
                                  {emp.avgCompletionPercentage.toFixed(1)}%
                                </span>
                                <Progress value={emp.avgCompletionPercentage} className="h-1.5 w-24" />
                              </div>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab 3: Expenses */}
          <TabsContent value="expenses" className="space-y-4 mt-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Expenses by Category</CardTitle>
                  <CardDescription>Spending distribution for {dateRange.label}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {analytics.expenses.byCategory.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-6 text-center">
                      No expenses logged in this period.
                    </p>
                  ) : (
                    analytics.expenses.byCategory.map(({ category, amount }) => (
                      <div key={category} className="space-y-1.5">
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-medium">{category}</span>
                          <span className="font-semibold">
                            LKR {amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <Progress
                          value={analytics.expenses.total > 0 ? (amount / analytics.expenses.total) * 100 : 0}
                          className="h-2"
                        />
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Expense Approvals Summary</CardTitle>
                  <CardDescription>Status overview for {dateRange.label}</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                    <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Approved</div>
                    <div className="text-xl font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                      LKR {analytics.expenses.approved.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20">
                    <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">Pending</div>
                    <div className="text-2xl font-bold text-amber-700 dark:text-amber-300 mt-1">
                      {analytics.expenses.pending}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20">
                    <div className="text-xs font-semibold text-rose-700 dark:text-rose-300">Rejected</div>
                    <div className="text-2xl font-bold text-rose-700 dark:text-rose-300 mt-1">
                      {analytics.expenses.rejected}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* Tab 4: Inventory & User Roles */}
          <TabsContent value="inventory_users" className="space-y-4 mt-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg flex items-center gap-2">
                    <Package className="h-5 w-5 text-primary" />
                    Inventory Snapshot
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center justify-between p-3 rounded-xl bg-surface-container/50">
                    <span className="text-sm font-medium">Total Active Items</span>
                    <span className="text-lg font-bold">{analytics.inventory.totalItems}</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-xl bg-rose-500/10">
                    <span className="text-sm font-medium text-rose-700 dark:text-rose-300">Low Stock Items</span>
                    <span className="text-lg font-bold text-rose-700 dark:text-rose-300">
                      {analytics.inventory.lowStock}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-500/10">
                    <span className="text-sm font-medium text-emerald-700 dark:text-emerald-300">Total Stock Value</span>
                    <span className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
                      LKR {analytics.inventory.totalValue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-xl bg-surface-container/50">
                    <span className="text-sm font-medium">Stock Movements ({dateRange.label})</span>
                    <span className="text-lg font-bold">{analytics.inventory.movements}</span>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg flex items-center gap-2">
                    <TrendingUp className="h-5 w-5 text-primary" />
                    Workforce Distribution by Role
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {Object.entries(analytics.users.byRole).map(([role, count]) => (
                    <div key={role} className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Badge variant="outline" className={cn('capitalize', getRoleBadgeClasses(role))}>
                          {role}
                        </Badge>
                        <span className="text-sm font-semibold">{count} user(s)</span>
                      </div>
                      <Progress
                        value={analytics.users.total > 0 ? (count / analytics.users.total) * 100 : 0}
                        className="h-2"
                      />
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* In-System Noreply Email Report Modal */}
      <ReportEmailDialog
        open={emailDialogOpen}
        onOpenChange={setEmailDialogOpen}
        payload={emailPayload}
        reportType={emailReportType}
        directory={directory}
      />
    </Layout>
  );
};

export default Reports;
