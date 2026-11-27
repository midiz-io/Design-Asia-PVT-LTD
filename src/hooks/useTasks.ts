import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';

export const useTasks = () => {
    const queryClient = useQueryClient();
    const { user } = useAuth();
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const { data: tasks, isLoading, error } = useQuery({
        queryKey: ['tasks'],
        staleTime: 60_000,
        queryFn: async () => {
            // 1. Fetch tasks with jobs relation
            const { data: tasksData, error: tasksError } = await supabase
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
                .order('created_at', { ascending: false });

            if (tasksError) throw tasksError;
            if (!tasksData || tasksData.length === 0) return [];

            const taskIds = tasksData.map(t => t.id);
            const userIds = new Set<string>(tasksData.map(t => t.created_by).filter(Boolean));

            // 2. Fetch related data in parallel (all scoped to fetched taskIds)
            const [
                timeSummaryResult,
                assigneesResult,
                attachmentsResult
            ] = await Promise.all([
                (supabase as any)
                    .from('v_task_time_summary')
                    .select('task_id, spent_seconds')
                    .in('task_id', taskIds),
                supabase
                    .from('task_assignees')
                    .select('task_id, user_id')
                    .in('task_id', taskIds),
                supabase
                    .from('task_attachments')
                    .select('*')
                    .in('task_id', taskIds)
                    .order('created_at', { ascending: false })
            ]);

            if (timeSummaryResult.error) throw timeSummaryResult.error;
            if (assigneesResult.error) throw assigneesResult.error;
            if (attachmentsResult.error) throw attachmentsResult.error;

            // 3. Collect unique user IDs and fetch profiles once
            const assigneesData = assigneesResult.data || [];
            assigneesData.forEach(a => {
                if (a.user_id) userIds.add(a.user_id);
            });

            const userIdList = Array.from(userIds);
            let profilesData: Array<{ id: string; full_name: string; email: string; phone: string | null }> = [];
            if (userIdList.length > 0) {
                const { data, error: profilesError } = await supabase
                    .from('profiles')
                    .select('id, full_name, email, phone')
                    .in('id', userIdList);
                if (profilesError) throw profilesError;
                profilesData = data || [];
            }

            // 4. Build O(1) lookup Maps instead of nested O(N*M) .find() / .filter()
            const timeSummaryMap = new Map<string, number>();
            for (const ts of (timeSummaryResult.data as any[]) || []) {
                timeSummaryMap.set(ts.task_id, ts.spent_seconds);
            }

            const profilesMap = new Map<string, typeof profilesData[number]>();
            for (const p of profilesData) {
                profilesMap.set(p.id, p);
            }

            const assigneesByTask = new Map<string, Array<{ task_id: string; user_id: string; profiles: typeof profilesData[number] | undefined }>>();
            for (const a of assigneesData) {
                const list = assigneesByTask.get(a.task_id);
                const enriched = { ...a, profiles: profilesMap.get(a.user_id) };
                if (list) list.push(enriched);
                else assigneesByTask.set(a.task_id, [enriched]);
            }

            const attachmentsByTask = new Map<string, any[]>();
            for (const att of attachmentsResult.data || []) {
                const list = attachmentsByTask.get(att.task_id);
                if (list) list.push(att);
                else attachmentsByTask.set(att.task_id, [att]);
            }

            // 5. Stitch cleanly in O(N)
            return tasksData.map(task => {
                const jobData = (task as any).jobs;
                return {
                    ...task,
                    spent_seconds: timeSummaryMap.get(task.id) ?? null,
                    profiles: profilesMap.get(task.created_by),
                    jobs: (Array.isArray(jobData) ? jobData[0] : jobData) || null,
                    task_assignees: assigneesByTask.get(task.id) || [],
                    task_attachments: attachmentsByTask.get(task.id) || []
                };
            });
        },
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
                        typeof query.queryKey[0] === 'string' && query.queryKey[0].endsWith('-stats')
                });
            }, 300);
        };

        const channel = supabase
            .channel(`tasks-multiplexed-${user.id}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'task_assignees' }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'task_time_entries', filter: `user_id=eq.${user.id}` }, scheduleInvalidate)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'task_attachments' }, scheduleInvalidate)
            .subscribe();

        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            void supabase.removeChannel(channel);
        };
    }, [queryClient, user?.id]);

    return {
        tasks,
        isLoading,
        error,
    };
};
