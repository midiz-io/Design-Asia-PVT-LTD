import { useQuery, useQueryClient, QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useEffect, useMemo, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';

const PAGE_SIZE = 1000;
const TASKS_CACHE_PREFIX = 'taskvision_tasks_cache_v1_';
const TASKS_CACHE_MAX_AGE_MS = 1000 * 60 * 30; // 30 minutes max cache hydration age

interface CachedTasksEnvelope {
    updatedAt: number;
    data: any[];
}

const getTasksCacheKey = (userId: string) => `${TASKS_CACHE_PREFIX}${userId}`;

export const readCachedTasks = (userId?: string | null): CachedTasksEnvelope | null => {
    if (!userId || typeof window === 'undefined') return null;
    try {
        const raw = sessionStorage.getItem(getTasksCacheKey(userId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as CachedTasksEnvelope;
        if (!parsed || !Array.isArray(parsed.data) || typeof parsed.updatedAt !== 'number') {
            return null;
        }
        if (Date.now() - parsed.updatedAt > TASKS_CACHE_MAX_AGE_MS) {
            sessionStorage.removeItem(getTasksCacheKey(userId));
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
};

const writeCachedTasks = (userId: string | undefined | null, data: any[]) => {
    if (!userId || typeof window === 'undefined') return;
    try {
        const envelope: CachedTasksEnvelope = {
            updatedAt: Date.now(),
            data,
        };
        sessionStorage.setItem(getTasksCacheKey(userId), JSON.stringify(envelope));
    } catch {
        // Ignore quota errors if task payload is unusually large
    }
};

export const clearCachedTasks = (userId?: string | null) => {
    if (typeof window === 'undefined') return;
    try {
        if (userId) {
            sessionStorage.removeItem(getTasksCacheKey(userId));
        } else {
            Object.keys(sessionStorage).forEach((key) => {
                if (key.startsWith(TASKS_CACHE_PREFIX)) {
                    sessionStorage.removeItem(key);
                }
            });
        }
    } catch {
        // Ignore storage errors
    }
};

/**
 * Fetches all rows from a PostgREST query transparently.
 * Returns in 1 single round-trip when total rows < 1000, and automatically
 * pages through remaining chunks if total rows >= 1000 so no tasks are truncated.
 */
async function fetchAllRows<T>(
    buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
): Promise<T[]> {
    const first = await buildQuery(0, PAGE_SIZE - 1);
    if (first.error) throw first.error;
    const rows = first.data || [];
    if (rows.length < PAGE_SIZE) {
        return rows;
    }

    const allRows = [...rows];
    let offset = PAGE_SIZE;
    while (true) {
        const next = await buildQuery(offset, offset + PAGE_SIZE - 1);
        if (next.error) throw next.error;
        const batch = next.data || [];
        allRows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
        offset += PAGE_SIZE;
    }
    return allRows;
}

/**
 * Single parallel round-trip loader for ALL tasks and their related metadata.
 * Eliminates the previous 3-step sequential waterfall (tasks -> relations -> profiles)
 * and avoids oversized `.in('task_id', ...)` URLs.
 */
export const fetchAllTasksData = async (userId?: string | null) => {
    const [
        tasksData,
        timeSummaryData,
        timeEntriesData,
        assigneesData,
        attachmentsData,
        supervisorLinksData,
        profilesData,
    ] = await Promise.all([
        fetchAllRows<any>((from, to) =>
            supabase
                .from('tasks')
                .select(`
          *,
          jobs (
            id,
            job_number,
            customer_name,
            category
          )
        `)
                .order('created_at', { ascending: false })
                .range(from, to),
        ),
        // Only pull tasks with recorded time; soft-fail so time view never blocks task rendering
        fetchAllRows<{ task_id: string; spent_seconds: number }>((from, to) =>
            (supabase as any)
                .from('v_task_time_summary')
                .select('task_id, spent_seconds')
                .not('spent_seconds', 'is', null)
                .range(from, to),
        ).catch((err) => {
            console.warn('v_task_time_summary query warning:', err);
            return [] as Array<{ task_id: string; spent_seconds: number }>;
        }),
        // Fetch raw time entries for exact start/end timestamps & closed-session duration accuracy
        fetchAllRows<{ task_id: string; started_at: string; ended_at: string | null }>((from, to) =>
            (supabase as any)
                .from('task_time_entries')
                .select('task_id, started_at, ended_at')
                .order('started_at', { ascending: true })
                .range(from, to),
        ).catch((err) => {
            console.warn('task_time_entries query warning:', err);
            return [] as Array<{ task_id: string; started_at: string; ended_at: string | null }>;
        }),
        fetchAllRows<{ task_id: string; user_id: string }>((from, to) =>
            supabase
                .from('task_assignees')
                .select('task_id, user_id')
                .range(from, to),
        ),
        fetchAllRows<any>((from, to) =>
            supabase
                .from('task_attachments')
                .select('id, task_id, file_name, file_url, file_type, uploaded_by, created_at')
                .order('created_at', { ascending: false })
                .range(from, to),
        ),
        fetchAllRows<{ supervisor_id: string; employee_id: string }>((from, to) =>
            supabase
                .from('supervisor_employees')
                .select('supervisor_id, employee_id')
                .range(from, to),
        ).catch((err) => {
            console.warn('supervisor_employees query warning:', err);
            return [] as Array<{ supervisor_id: string; employee_id: string }>;
        }),
        fetchAllRows<{ id: string; full_name: string; email: string; phone: string | null }>((from, to) =>
            supabase
                .from('profiles')
                .select('id, full_name, email, phone')
                .range(from, to),
        ),
    ]);

    if (!tasksData || tasksData.length === 0) {
        writeCachedTasks(userId, []);
        return [];
    }

    // Build O(1) lookup Maps
    const timeSummaryMap = new Map<string, number>();
    for (const ts of timeSummaryData) {
        timeSummaryMap.set(ts.task_id, Math.max(0, Number(ts.spent_seconds) || 0));
    }

    const timeEntriesByTask = new Map<
        string,
        Array<{ task_id: string; started_at: string; ended_at: string | null }>
    >();
    for (const entry of timeEntriesData) {
        const list = timeEntriesByTask.get(entry.task_id);
        if (list) list.push(entry);
        else timeEntriesByTask.set(entry.task_id, [entry]);
    }

    const profilesMap = new Map<string, typeof profilesData[number]>();
    for (const p of profilesData) {
        profilesMap.set(p.id, p);
    }

    const superiorsByEmployee = new Map<string, string[]>();
    for (const link of supervisorLinksData) {
        const list = superiorsByEmployee.get(link.employee_id);
        if (list) {
            if (!list.includes(link.supervisor_id)) list.push(link.supervisor_id);
        } else {
            superiorsByEmployee.set(link.employee_id, [link.supervisor_id]);
        }
    }

    const assigneesByTask = new Map<
        string,
        Array<{ task_id: string; user_id: string; profiles: typeof profilesData[number] | undefined }>
    >();
    for (const a of assigneesData) {
        const list = assigneesByTask.get(a.task_id);
        const enriched = { ...a, profiles: profilesMap.get(a.user_id) };
        if (list) list.push(enriched);
        else assigneesByTask.set(a.task_id, [enriched]);
    }

    const attachmentsByTask = new Map<string, any[]>();
    for (const att of attachmentsData) {
        const list = attachmentsByTask.get(att.task_id);
        if (list) list.push(att);
        else attachmentsByTask.set(att.task_id, [att]);
    }

    // Stitch cleanly in O(N) with Superior authorization metadata & allow_employee_edit
    const result = tasksData.map((task) => {
        const jobData = (task as any).jobs;
        const taskAssignees = assigneesByTask.get(task.id) || [];

        const superiorIdSet = new Set<string>();
        taskAssignees.forEach((a) => {
            (superiorsByEmployee.get(a.user_id) || []).forEach((sid) => superiorIdSet.add(sid));
        });
        if (task.created_by) {
            (superiorsByEmployee.get(task.created_by) || []).forEach((sid) => superiorIdSet.add(sid));
        }

        const assignedSuperiorIds = Array.from(superiorIdSet);
        const assignedSuperiors = assignedSuperiorIds
            .map((sid) => profilesMap.get(sid))
            .filter((p): p is typeof profilesData[number] => Boolean(p));

        // Compute exact start-to-end tracked duration from task_time_entries (caps legacy unclosed entries on completed tasks)
        const taskEntries = timeEntriesByTask.get(task.id) || [];
        let actualStartedAt: string | null = null;
        let actualEndedAt: string | null = null;
        let computedSpentSeconds: number | null = timeSummaryMap.get(task.id) ?? null;

        if (taskEntries.length > 0) {
            actualStartedAt = taskEntries[0].started_at || null;
            let closedSum = 0;
            let hasOpenEntry = false;
            const isTaskEnded = task.status === 'completed' || task.status === 'cancelled';
            const fallbackEndIso = (task as any).completed_at || task.updated_at || null;

            for (const entry of taskEntries) {
                const sMs = entry.started_at ? new Date(entry.started_at).getTime() : NaN;
                if (entry.ended_at) {
                    const eMs = new Date(entry.ended_at).getTime();
                    if (!Number.isNaN(sMs) && !Number.isNaN(eMs) && eMs > sMs) {
                        closedSum += Math.floor((eMs - sMs) / 1000);
                    }
                    if (!actualEndedAt || new Date(entry.ended_at).getTime() > new Date(actualEndedAt).getTime()) {
                        actualEndedAt = entry.ended_at;
                    }
                } else {
                    hasOpenEntry = true;
                    if (isTaskEnded && fallbackEndIso) {
                        const capMs = new Date(fallbackEndIso).getTime();
                        if (!Number.isNaN(sMs) && !Number.isNaN(capMs) && capMs > sMs) {
                            closedSum += Math.floor((capMs - sMs) / 1000);
                        }
                        if (!actualEndedAt) actualEndedAt = fallbackEndIso;
                    }
                }
            }

            if (!hasOpenEntry || isTaskEnded) {
                computedSpentSeconds = closedSum;
            } else {
                const summaryVal = timeSummaryMap.get(task.id);
                computedSpentSeconds = summaryVal != null ? Math.max(closedSum, summaryVal) : closedSum;
            }
        } else if (task.status === 'completed' && (task as any).completed_at) {
            actualEndedAt = (task as any).completed_at;
        }

        return {
            ...task,
            allow_employee_edit: Boolean((task as any).allow_employee_edit),
            verified_by: (task as any).verified_by ?? null,
            verified_at: (task as any).verified_at ?? null,
            approver_profile: task.approved_by ? profilesMap.get(task.approved_by) || null : null,
            verifier_profile: (task as any).verified_by ? profilesMap.get((task as any).verified_by) || null : null,
            actual_started_at: actualStartedAt,
            actual_ended_at: actualEndedAt,
            spent_seconds: computedSpentSeconds,
            profiles: profilesMap.get(task.created_by),
            jobs: (Array.isArray(jobData) ? jobData[0] : jobData) || null,
            task_assignees: taskAssignees,
            task_attachments: attachmentsByTask.get(task.id) || [],
            assigned_superior_ids: assignedSuperiorIds,
            assigned_superiors: assignedSuperiors,
        };
    });

    writeCachedTasks(userId, result);
    return result;
};

/**
 * Prefetch all tasks into React Query cache (called on hover / idle in Layout)
 * so navigating to /tasks renders all tasks instantaneously.
 */
export const prefetchTasks = (queryClient: QueryClient, userId?: string | null) => {
    if (!userId) return;
    void queryClient.prefetchQuery({
        queryKey: ['tasks', userId],
        queryFn: () => fetchAllTasksData(userId),
        staleTime: 60_000,
    });
};

export const useTasks = () => {
    const queryClient = useQueryClient();
    const { user } = useAuth();
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const cachedEnvelope = useMemo(() => readCachedTasks(user?.id), [user?.id]);

    const { data: tasks, isLoading, isFetching, error } = useQuery({
        queryKey: ['tasks', user?.id ?? 'anonymous'],
        enabled: Boolean(user?.id),
        staleTime: 60_000,
        gcTime: 1000 * 60 * 15,
        initialData: cachedEnvelope ? cachedEnvelope.data : undefined,
        initialDataUpdatedAt: cachedEnvelope ? cachedEnvelope.updatedAt : undefined,
        queryFn: () => fetchAllTasksData(user?.id),
    });

    // Multiplexed single realtime channel with 300ms debounced invalidation
    useEffect(() => {
        if (!user) return;

        const scheduleInvalidate = () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            debounceRef.current = setTimeout(() => {
                void queryClient.invalidateQueries({ queryKey: ['tasks'] });
                void queryClient.invalidateQueries({
                    predicate: (query) =>
                        typeof query.queryKey[0] === 'string' && query.queryKey[0].endsWith('-stats'),
                });
            }, 300);
        };

        const channel = supabase
            .channel(`tasks-multiplexed-${user.id}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'task_assignees' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'task_time_entries' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'task_attachments' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'supervisor_employees' }, scheduleInvalidate)
            .subscribe();

        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            void supabase.removeChannel(channel);
        };
    }, [queryClient, user?.id]);

    return {
        tasks,
        isLoading: !user?.id ? true : isLoading,
        isFetching,
        error,
    };
};
