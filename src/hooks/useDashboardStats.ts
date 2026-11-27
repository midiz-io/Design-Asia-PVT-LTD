import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useRef } from "react";

export interface DashboardStats {
    totalTasks: number;
    completedTasks: number;
    notStartedTasks: number;
    urgentTasks: number;
    inProgressTasks: number;
    overdueTasks: number;
    incompleteTasks: number;
    totalExpenses: number;
    pendingExpenses: number;
    lowStockItems: number;
    activeLocations: number;
}

export interface RecentActivity {
    id: string;
    type: 'task' | 'expense' | 'inventory';
    title: string;
    description: string;
    timestamp: string;
    status?: string;
}

export interface TasksByPriority {
    low: number;
    medium: number;
    high: number;
    urgent: number;
}

export interface TeamMember {
    id: string;
    full_name: string;
    email: string;
    department: string;
    task_count: number;
    completion_rate: number;
}

/** Build an O(1) task -> assignee full names map using a profiles Map */
const buildTaskAssigneesMap = (
    assigneesData: Array<{ task_id: string; user_id: string }>,
    profilesData: Array<{ id: string; full_name: string }>
): Record<string, string[]> => {
    const profileMap = new Map<string, string>();
    for (const p of profilesData) {
        profileMap.set(p.id, p.full_name);
    }

    const map: Record<string, string[]> = {};
    for (const curr of assigneesData) {
        const fullName = profileMap.get(curr.user_id);
        if (fullName) {
            if (!map[curr.task_id]) map[curr.task_id] = [];
            map[curr.task_id].push(fullName);
        }
    }
    return map;
};

// Admin Stats Hook — Single round-trip, O(N) single-pass aggregation, debounced realtime
export const useAdminStats = (userId: string | undefined) => {
    const queryClient = useQueryClient();
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const query = useQuery({
        queryKey: ['admin-stats', userId],
        staleTime: 60_000,
        queryFn: async () => {
            if (!userId) throw new Error("User ID required");

            const [tasksRes, expensesRes, inventoryRes, assigneesRes, profilesRes, rolesRes] = await Promise.all([
                supabase.from('tasks').select('id, title, status, priority, due_date, created_at, created_by'),
                supabase.from('petty_cash_transactions').select('id, amount, description, status, created_at'),
                supabase.from('inventory_items').select('reorder_level, stock_levels(current_quantity)').eq('is_active', true) as any,
                supabase.from('task_assignees').select('task_id, user_id'),
                supabase.from('profiles').select('id, full_name'),
                supabase.from('user_roles').select('user_id, role')
            ]);

            const tasks = tasksRes.data || [];
            const expenses = expensesRes.data || [];
            const inventory = inventoryRes.data || [];
            const taskAssigneesMap = buildTaskAssigneesMap(assigneesRes.data || [], profilesRes.data || []);

            const userRolesMap = new Map<string, string>();
            for (const r of rolesRes.data || []) {
                userRolesMap.set(r.user_id, r.role);
            }

            const nowMs = Date.now();
            let completedTasks = 0;
            let notStartedTasks = 0;
            let inProgressTasks = 0;
            let urgentTasks = 0;
            let overdueTasks = 0;
            let incompleteTasks = 0;

            const priorityCounts: TasksByPriority = { low: 0, medium: 0, high: 0, urgent: 0 };
            const totalTasksList: any[] = [];
            const overdueTasksList: any[] = [];
            const incompleteTasksList: any[] = [];
            const completedTasksList: any[] = [];
            const notStartedTasksList: any[] = [];
            const urgentTasksList: any[] = [];

            for (const t of tasks) {
                const role = userRolesMap.get(t.created_by) || 'employee';
                const mapped = {
                    ...t,
                    creator_type: role === 'employee' ? 'Self-Created' : 'Supervisor-Created',
                    assignees: taskAssigneesMap[t.id] || []
                };
                totalTasksList.push(mapped);

                if (t.priority === 'low') priorityCounts.low++;
                else if (t.priority === 'medium') priorityCounts.medium++;
                else if (t.priority === 'high') priorityCounts.high++;
                else if (t.priority === 'urgent') {
                    priorityCounts.urgent++;
                    urgentTasks++;
                    urgentTasksList.push(mapped);
                }

                if (t.status === 'completed') {
                    completedTasks++;
                    completedTasksList.push(mapped);
                } else {
                    if (t.status === 'not_started') {
                        notStartedTasks++;
                        notStartedTasksList.push(mapped);
                    } else if (t.status === 'in_progress') {
                        inProgressTasks++;
                    }
                    if (t.status !== 'cancelled') {
                        incompleteTasks++;
                        incompleteTasksList.push(mapped);
                        if (t.due_date && new Date(t.due_date).getTime() < nowMs) {
                            overdueTasks++;
                            overdueTasksList.push(mapped);
                        }
                    }
                }
            }

            let totalExpenses = 0;
            let pendingExpenses = 0;
            for (const e of expenses) {
                totalExpenses += parseFloat(e.amount?.toString() || '0') || 0;
                if (e.status === 'pending') pendingExpenses++;
            }

            let lowStockItems = 0;
            for (const item of inventory as any[]) {
                const totalStock = item.stock_levels?.reduce((sum: number, level: any) => sum + (level.current_quantity || 0), 0) || 0;
                if (totalStock <= (item.reorder_level as number)) lowStockItems++;
            }

            const stats: DashboardStats = {
                totalTasks: tasks.length,
                completedTasks,
                notStartedTasks,
                inProgressTasks,
                urgentTasks,
                overdueTasks,
                incompleteTasks,
                totalExpenses,
                pendingExpenses,
                lowStockItems,
                activeLocations: 0,
            };

            // Derive recent activities in-memory (saves 2 redundant DB queries!)
            const recentTasks = [...tasks]
                .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                .slice(0, 5);
            const recentExpenses = [...expenses]
                .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                .slice(0, 5);

            const activities: RecentActivity[] = [
                ...recentTasks.map(t => ({
                    id: t.id,
                    type: 'task' as const,
                    title: t.title,
                    description: `Task ${t.status}`,
                    timestamp: t.created_at,
                    status: t.status,
                })),
                ...recentExpenses.map(e => ({
                    id: e.id,
                    type: 'expense' as const,
                    title: `LKR ${e.amount} Expense`,
                    description: e.description || 'No description',
                    timestamp: e.created_at,
                    status: e.status,
                })),
            ]
                .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                .slice(0, 10);

            return {
                stats,
                priorityCounts,
                activities,
                overdueTasksList,
                incompleteTasksList,
                totalTasksList,
                completedTasksList,
                notStartedTasksList,
                urgentTasksList,
            };
        },
        enabled: !!userId,
    });

    useEffect(() => {
        if (!userId) return;
        const scheduleInvalidate = () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            debounceRef.current = setTimeout(() => {
                void queryClient.invalidateQueries({ queryKey: ['admin-stats', userId] });
            }, 300);
        };

        const channel = supabase.channel('admin-dashboard-changes')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'petty_cash_transactions' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'task_assignees' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, scheduleInvalidate)
            .subscribe();

        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            void supabase.removeChannel(channel);
        };
    }, [userId, queryClient]);

    return query;
};

// Employee Stats Hook
export const useEmployeeStats = (userId: string | undefined) => {
    const queryClient = useQueryClient();
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const query = useQuery({
        queryKey: ['employee-stats', userId],
        staleTime: 60_000,
        queryFn: async () => {
            if (!userId) throw new Error("User ID required");

            const [assignedTasksRes, selfCreatedTasksRes, expensesRes, messagesRes, assigneesRes, profilesRes] = await Promise.all([
                supabase.from('task_assignees').select('task_id').eq('user_id', userId),
                supabase.from('tasks').select('id, created_by').eq('created_by', userId),
                supabase.from('petty_cash_transactions').select('id, amount, description, status, created_at').eq('employee_id', userId),
                supabase.from('chat_messages').select('id').eq('receiver_id', userId).eq('is_read', false),
                supabase.from('task_assignees').select('task_id, user_id'),
                supabase.from('profiles').select('id, full_name')
            ]);

            const taskAssigneesMap = buildTaskAssigneesMap(assigneesRes.data || [], profilesRes.data || []);

            const assignedTaskIds = (assignedTasksRes.data || []).map(t => t.task_id);
            const selfCreatedTaskIds = (selfCreatedTasksRes.data || []).map(t => t.id);
            const taskIds = Array.from(new Set([...assignedTaskIds, ...selfCreatedTaskIds]));

            let tasks: any[] = [];
            if (taskIds.length > 0) {
                const { data } = await supabase
                    .from('tasks')
                    .select('id, title, status, priority, due_date, created_at, rejected_at, rejection_reason, created_by')
                    .in('id', taskIds);
                tasks = (data || []).map(t => ({
                    ...t,
                    creator_type: t.created_by === userId ? 'Self-Created' : 'Supervisor-Created',
                    assignees: taskAssigneesMap[t.id] || []
                }));
            }

            const expenses = expensesRes.data || [];
            const nowMs = Date.now();

            const overdueTasksList: any[] = [];
            const incompleteTasksList: any[] = [];
            const completedTasksList: any[] = [];
            const notStartedTasksList: any[] = [];
            const urgentTasksList: any[] = [];
            let inProgressTasks = 0;
            let rejectedTasks = 0;

            for (const t of tasks) {
                if (t.priority === 'urgent') urgentTasksList.push(t);
                if (t.rejected_at !== null && t.status === 'in_progress') rejectedTasks++;
                if (t.status === 'completed') {
                    completedTasksList.push(t);
                } else {
                    if (t.status === 'not_started') notStartedTasksList.push(t);
                    else if (t.status === 'in_progress') inProgressTasks++;
                    if (t.status !== 'cancelled') {
                        incompleteTasksList.push(t);
                        if (t.due_date && new Date(t.due_date).getTime() < nowMs) {
                            overdueTasksList.push(t);
                        }
                    }
                }
            }

            const stats = {
                myTasks: tasks.length,
                completedTasks: completedTasksList.length,
                notStartedTasks: notStartedTasksList.length,
                inProgressTasks,
                urgentTasks: urgentTasksList.length,
                overdueTasks: overdueTasksList.length,
                incompleteTasks: incompleteTasksList.length,
                rejectedTasks,
                myExpenses: expenses.length,
                pendingExpenses: expenses.filter(e => e.status === 'pending').length,
                unreadMessages: messagesRes.data?.length || 0,
                locationUpdates: 0,
            };

            const recentTasks = [...tasks].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 5);
            const recentExpenses = [...expenses].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 5);

            return {
                stats,
                recentTasks,
                recentExpenses,
                overdueTasksList,
                incompleteTasksList,
                totalTasksList: tasks,
                completedTasksList,
                notStartedTasksList,
                urgentTasksList,
            };
        },
        enabled: !!userId,
    });

    useEffect(() => {
        if (!userId) return;
        const scheduleInvalidate = () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            debounceRef.current = setTimeout(() => {
                void queryClient.invalidateQueries({ queryKey: ['employee-stats', userId] });
            }, 300);
        };

        const channel = supabase.channel(`employee-dashboard-${userId}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'task_assignees', filter: `user_id=eq.${userId}` }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'petty_cash_transactions', filter: `employee_id=eq.${userId}` }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages', filter: `receiver_id=eq.${userId}` }, scheduleInvalidate)
            .subscribe();

        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            void supabase.removeChannel(channel);
        };
    }, [userId, queryClient]);

    return query;
};

// Manager Stats Hook
export const useManagerStats = (userId: string | undefined) => {
    const queryClient = useQueryClient();
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const query = useQuery({
        queryKey: ['manager-stats', userId],
        staleTime: 60_000,
        queryFn: async () => {
            if (!userId) throw new Error("User ID required");

            const { data: teamRoles } = await supabase.from('user_roles').select('user_id').in('role', ['employee', 'supervisor']);
            const teamUserIds = (teamRoles || []).map(tr => tr.user_id);

            if (teamUserIds.length === 0) {
                return {
                    stats: { teamMembers: 0, activeTasks: 0, completedTasks: 0, pendingApprovals: 0, teamExpenses: 0, pendingExpenses: 0, teamLocations: 0, unreadMessages: 0, overdueTasks: 0, incompleteTasks: 0 },
                    teamMembers: [],
                    pendingApprovals: [],
                    overdueTasksList: [],
                    incompleteTasksList: []
                };
            }

            const [profilesRes, taskAssigneesRes, expensesRes, messagesRes, allAssigneesRes, allProfilesRes] = await Promise.all([
                supabase.from('profiles').select('id, full_name, email, department').in('id', teamUserIds),
                supabase.from('task_assignees').select('task_id, user_id').in('user_id', teamUserIds),
                supabase.from('petty_cash_transactions').select('id, amount, description, status, employee_id, created_at').in('employee_id', teamUserIds),
                supabase.from('chat_messages').select('id').eq('receiver_id', userId).eq('is_read', false),
                supabase.from('task_assignees').select('task_id, user_id'),
                supabase.from('profiles').select('id, full_name')
            ]);

            const taskAssigneesMap = buildTaskAssigneesMap(allAssigneesRes.data || [], allProfilesRes.data || []);

            const profiles = profilesRes.data || [];
            const profileNameMap = new Map(profiles.map(p => [p.id, p.full_name]));
            const taskAssignees = taskAssigneesRes.data || [];
            const teamExpenses = expensesRes.data || [];
            const teamTaskIds = Array.from(new Set(taskAssignees.map(ta => ta.task_id)));

            let teamTasks: any[] = [];
            if (teamTaskIds.length > 0) {
                const { data } = await supabase.from('tasks').select('id, title, status, priority, due_date').in('id', teamTaskIds);
                teamTasks = (data || []).map(t => ({ ...t, assignees: taskAssigneesMap[t.id] || [] }));
            }

            const teamTaskStatusMap = new Map(teamTasks.map(t => [t.id, t.status]));
            const userTaskStats: Record<string, { total: number; completed: number }> = {};
            for (const ta of taskAssignees) {
                if (!userTaskStats[ta.user_id]) userTaskStats[ta.user_id] = { total: 0, completed: 0 };
                userTaskStats[ta.user_id].total++;
                if (teamTaskStatusMap.get(ta.task_id) === 'completed') userTaskStats[ta.user_id].completed++;
            }

            const teamMembers: TeamMember[] = profiles.map(p => ({
                ...p,
                task_count: userTaskStats[p.id]?.total || 0,
                completion_rate: userTaskStats[p.id]?.total > 0 ? (userTaskStats[p.id].completed / userTaskStats[p.id].total) * 100 : 0,
            })).sort((a, b) => b.completion_rate - a.completion_rate).slice(0, 5);

            const pendingApprovals = teamExpenses
                .filter(e => e.status === 'pending')
                .map(e => ({
                    id: e.id,
                    type: 'expense' as const,
                    title: e.description,
                    amount: e.amount,
                    employee_name: profileNameMap.get(e.employee_id) || 'Unknown',
                    created_at: e.created_at,
                }))
                .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                .slice(0, 5);

            const nowMs = Date.now();
            const overdueTasksList: any[] = [];
            const incompleteTasksList: any[] = [];
            const completedTasksList: any[] = [];
            const notStartedTasksList: any[] = [];
            const urgentTasksList: any[] = [];
            let activeTasks = 0;

            for (const t of teamTasks) {
                if (t.priority === 'urgent') urgentTasksList.push(t);
                if (t.status === 'completed') completedTasksList.push(t);
                else {
                    if (t.status === 'not_started') notStartedTasksList.push(t);
                    if (t.status === 'in_progress' || t.status === 'not_started') activeTasks++;
                    if (t.status !== 'cancelled') {
                        incompleteTasksList.push(t);
                        if (t.due_date && new Date(t.due_date).getTime() < nowMs) overdueTasksList.push(t);
                    }
                }
            }

            const stats = {
                teamMembers: profiles.length,
                activeTasks,
                completedTasks: completedTasksList.length,
                pendingApprovals: pendingApprovals.length,
                teamExpenses: teamExpenses.length,
                pendingExpenses: teamExpenses.filter(e => e.status === 'pending').length,
                teamLocations: 0,
                unreadMessages: messagesRes.data?.length || 0,
                overdueTasks: overdueTasksList.length,
                incompleteTasks: incompleteTasksList.length,
            };

            return {
                stats,
                teamMembers,
                pendingApprovals,
                overdueTasksList,
                incompleteTasksList,
                totalTasksList: teamTasks,
                completedTasksList,
                notStartedTasksList,
                urgentTasksList,
            };
        },
        enabled: !!userId,
    });

    useEffect(() => {
        if (!userId) return;
        const scheduleInvalidate = () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            debounceRef.current = setTimeout(() => {
                void queryClient.invalidateQueries({ queryKey: ['manager-stats', userId] });
            }, 300);
        };

        const channel = supabase.channel(`manager-dashboard-${userId}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'task_assignees' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'petty_cash_transactions' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages', filter: `receiver_id=eq.${userId}` }, scheduleInvalidate)
            .subscribe();

        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            void supabase.removeChannel(channel);
        };
    }, [userId, queryClient]);

    return query;
};

// Supervisor Stats Hook
export const useSupervisorStats = (userId: string | undefined) => {
    const queryClient = useQueryClient();
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const query = useQuery({
        queryKey: ['supervisor-stats', userId],
        staleTime: 60_000,
        queryFn: async () => {
            if (!userId) throw new Error("User ID required");

            const { data: teamAssignments } = await supabase
                .from('supervisor_employees')
                .select('employee_id')
                .eq('supervisor_id', userId);

            const teamUserIds = (teamAssignments || []).map(tr => tr.employee_id);

            if (teamUserIds.length === 0) {
                return {
                    stats: { fieldTeam: 0, activeLocations: 0, completedTasks: 0, pendingTasks: 0, locationUpdates: 0, fieldExpenses: 0, geofenceAlerts: 0, unreadMessages: 0, overdueTasks: 0, incompleteTasks: 0 },
                    fieldMembers: [],
                    locationAlerts: [],
                    overdueTasksList: [],
                    incompleteTasksList: []
                };
            }

            const [profilesRes, taskAssigneesRes, messagesRes, allAssigneesRes, allProfilesRes] = await Promise.all([
                supabase.from('profiles').select('id, full_name, email, department').in('id', teamUserIds),
                supabase.from('task_assignees').select('task_id, user_id').in('user_id', teamUserIds),
                supabase.from('chat_messages').select('id').eq('receiver_id', userId).eq('is_read', false),
                supabase.from('task_assignees').select('task_id, user_id'),
                supabase.from('profiles').select('id, full_name')
            ]);

            const taskAssigneesMap = buildTaskAssigneesMap(allAssigneesRes.data || [], allProfilesRes.data || []);

            const profiles = profilesRes.data || [];
            const taskAssignees = taskAssigneesRes.data || [];
            const teamTaskIds = Array.from(new Set(taskAssignees.map(ta => ta.task_id)));

            let teamTasks: any[] = [];
            if (teamTaskIds.length > 0) {
                const { data } = await supabase.from('tasks').select('id, status, due_date, title, priority').in('id', teamTaskIds);
                teamTasks = (data || []).map(t => ({ ...t, assignees: taskAssigneesMap[t.id] || [] }));
            }

            const teamTaskStatusMap = new Map(teamTasks.map(t => [t.id, t.status]));
            const userActiveTasks: Record<string, number> = {};
            for (const ta of taskAssignees) {
                const st = teamTaskStatusMap.get(ta.task_id);
                if (st === 'not_started' || st === 'in_progress') {
                    userActiveTasks[ta.user_id] = (userActiveTasks[ta.user_id] || 0) + 1;
                }
            }

            const fieldMembers = profiles.map(p => ({
                ...p,
                last_location: 'No location data',
                last_update: undefined as string | undefined,
                battery_level: undefined as number | undefined,
                active_tasks: userActiveTasks[p.id] || 0,
            })).slice(0, 6);

            const nowMs = Date.now();
            const overdueTasksList: any[] = [];
            const incompleteTasksList: any[] = [];
            const completedTasksList: any[] = [];
            const notStartedTasksList: any[] = [];
            const urgentTasksList: any[] = [];
            let pendingTasks = 0;

            for (const t of teamTasks) {
                if (t.priority === 'urgent') urgentTasksList.push(t);
                if (t.status === 'completed') completedTasksList.push(t);
                else {
                    if (t.status === 'not_started') notStartedTasksList.push(t);
                    if (t.status === 'not_started' || t.status === 'in_progress') pendingTasks++;
                    if (t.status !== 'cancelled') {
                        incompleteTasksList.push(t);
                        if (t.due_date && new Date(t.due_date).getTime() < nowMs) overdueTasksList.push(t);
                    }
                }
            }

            const stats = {
                fieldTeam: profiles.length,
                activeLocations: 0,
                completedTasks: completedTasksList.length,
                pendingTasks,
                locationUpdates: 0,
                fieldExpenses: 0,
                geofenceAlerts: 0,
                unreadMessages: messagesRes.data?.length || 0,
                overdueTasks: overdueTasksList.length,
                incompleteTasks: incompleteTasksList.length,
            };

            return {
                stats,
                fieldMembers,
                locationAlerts: [],
                overdueTasksList,
                incompleteTasksList,
                totalTasksList: teamTasks,
                completedTasksList,
                notStartedTasksList,
                urgentTasksList,
            };
        },
        enabled: !!userId,
    });

    useEffect(() => {
        if (!userId) return;
        const scheduleInvalidate = () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            debounceRef.current = setTimeout(() => {
                void queryClient.invalidateQueries({ queryKey: ['supervisor-stats', userId] });
            }, 300);
        };

        const channel = supabase.channel(`supervisor-dashboard-${userId}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'task_assignees' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'supervisor_employees', filter: `supervisor_id=eq.${userId}` }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages', filter: `receiver_id=eq.${userId}` }, scheduleInvalidate)
            .subscribe();

        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            void supabase.removeChannel(channel);
        };
    }, [userId, queryClient]);

    return query;
};
