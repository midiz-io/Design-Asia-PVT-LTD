import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

interface TimerState {
  taskId: string;
  runningEntryId: string | null;
  isRunning: boolean;
  /** Accumulated seconds from all PREVIOUSLY CLOSED time entries for this task (never includes current running session) */
  baseSeconds: number;
  /** Client-clock ms timestamp corresponding to when the current running session started (adjusted for any clock skew) */
  lastSyncedAt: number;
  /** Server-clock ms timestamp of the active entry's `started_at` column (used to guarantee ended_at >= started_at) */
  serverStartedAtMs: number | null;
  estimatedHours: number | null;
  startedBy: string | null;
}

interface RawTimeEntry {
  id: string;
  task_id: string;
  user_id: string;
  started_at: string;
  ended_at: string | null;
}

interface TimerContextType {
  getTimerState: (taskId: string) => TimerState | null;
  getTotalSeconds: (taskId: string, fallbackSeconds?: number) => number;
  getFormattedTime: (taskId: string, fallbackSeconds?: number) => string;
  getRemainingTime: (taskId: string, estimatedHours?: number | null, fallbackSeconds?: number) => number | null;
  isTimerRunning: (taskId: string) => boolean;
  startTimer: (taskId: string, estimatedHours?: number | null) => Promise<void>;
  stopTimer: (taskId: string) => Promise<void>;
  finalizeTaskTimers: (taskId: string) => Promise<void>;
}

const TimerContext: React.Context<TimerContextType | undefined> =
  ((globalThis as any).__DAG_TIMER_CONTEXT__ as React.Context<TimerContextType | undefined> | undefined) ??
  ((globalThis as any).__DAG_TIMER_CONTEXT__ = createContext<TimerContextType | undefined>(undefined));

const INITIAL_TIMER_STATE = (taskId: string): TimerState => ({
  taskId,
  runningEntryId: null,
  isRunning: false,
  baseSeconds: 0,
  lastSyncedAt: Date.now(),
  serverStartedAtMs: null,
  estimatedHours: null,
  startedBy: null,
});

export const formatTimerSeconds = (totalSeconds: number): string => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')}`;
};

const computeElapsedSeconds = (startMs: number, endMs: number): number =>
  Math.max(0, Math.floor((endMs - startMs) / 1000));

/**
 * Sum exact elapsed seconds from CLOSED (ended_at !== null) time entries.
 * Because both started_at and ended_at are generated from the same Postgres server clock,
 * closed entry sums have zero client/server clock skew.
 */
const sumClosedEntrySeconds = (entries: RawTimeEntry[]): number => {
  let total = 0;
  for (const e of entries) {
    if (!e.started_at || !e.ended_at) continue;
    const startMs = new Date(e.started_at).getTime();
    const endMs = new Date(e.ended_at).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      total += Math.floor((endMs - startMs) / 1000);
    }
  }
  return Math.max(0, total);
};

export const TimerProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [timers, setTimers] = useState<Map<string, TimerState>>(new Map());
  const [spentSecondsMap, setSpentSecondsMap] = useState<Map<string, number>>(new Map());
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  // Calibrated offset: serverNowMs - clientDateNowMs (eliminates PC clock vs Postgres NOW() skew)
  const serverClockOffsetMsRef = useRef<number>(0);

  const getAlignedServerNowIso = (minStartMs?: number | null): string => {
    const estimatedServerNow = Date.now() + serverClockOffsetMsRef.current;
    const clampedMs =
      typeof minStartMs === 'number' && !Number.isNaN(minStartMs)
        ? Math.max(estimatedServerNow, minStartMs)
        : estimatedServerNow;
    return new Date(clampedMs).toISOString();
  };

  const updateSpentSeconds = useCallback((taskId: string, seconds: number) => {
    const safe = Math.max(0, Math.floor(seconds));
    setSpentSecondsMap((prev) => {
      const next = new Map(prev);
      next.set(taskId, safe);
      return next;
    });
  }, []);

  /**
   * Fetch exact closed-entry seconds + any open entry + summary view for a task.
   * Computing closed entries separately from the active running entry prevents double-counting
   * and eliminates client-vs-server clock drift.
   */
  const fetchTaskTimerBreakdown = useCallback(async (taskId: string) => {
    const [entriesRes, summaryRes] = await Promise.all([
      (supabase as any)
        .from('task_time_entries')
        .select('id, task_id, user_id, started_at, ended_at')
        .eq('task_id', taskId)
        .order('started_at', { ascending: false }),
      (supabase as any)
        .from('v_task_time_summary')
        .select('spent_seconds')
        .eq('task_id', taskId)
        .maybeSingle(),
    ]);

    const entries: RawTimeEntry[] = Array.isArray(entriesRes.data) ? entriesRes.data : [];
    const closedSeconds = sumClosedEntrySeconds(entries);
    const openEntries = entries.filter((e) => !e.ended_at);
    const rawSummary = summaryRes.data?.spent_seconds != null ? Math.max(0, Number(summaryRes.data.spent_seconds)) : null;

    // When entries are readable and all are closed, closedSeconds is the ground truth.
    // If RLS hid entries for another user, fall back to rawSummary.
    const totalCompletedSeconds =
      entries.length > 0 && openEntries.length === 0
        ? closedSeconds
        : rawSummary !== null
          ? Math.max(closedSeconds, rawSummary)
          : closedSeconds;

    return {
      entries,
      openEntries,
      closedSeconds,
      rawSummary,
      totalCompletedSeconds,
    };
  }, []);

  const fetchTaskSpentSeconds = useCallback(
    async (taskId: string): Promise<number> => {
      try {
        const breakdown = await fetchTaskTimerBreakdown(taskId);
        const seconds =
          breakdown.openEntries.length === 0
            ? breakdown.totalCompletedSeconds
            : breakdown.rawSummary ?? breakdown.closedSeconds;
        updateSpentSeconds(taskId, seconds);
        return seconds;
      } catch (error) {
        console.error('Error fetching task spent seconds:', error);
        const existing = timers.get(taskId);
        if (existing) return existing.baseSeconds;
        return spentSecondsMap.get(taskId) ?? 0;
      }
    },
    [fetchTaskTimerBreakdown, spentSecondsMap, timers, updateSpentSeconds],
  );

  const upsertTimer = useCallback((taskId: string, updater: (prev: TimerState) => TimerState) => {
    setTimers((prev) => {
      const next = new Map(prev);
      const existing = next.get(taskId) || INITIAL_TIMER_STATE(taskId);
      next.set(taskId, updater(existing));
      return next;
    });
  }, []);

  const startTimer = async (taskId: string, estimatedHours?: number | null) => {
    if (!user) return;

    const existingRunning = timers.get(taskId);
    if (existingRunning?.isRunning && existingRunning.startedBy === user.id) {
      return;
    }

    const tempId = `temp-${taskId}-${Date.now()}`;
    const clickNowMs = Date.now();
    const optimisticBase = spentSecondsMap.get(taskId) ?? 0;

    try {
      // 1. Instant optimistic UI start (smooth monotonic stopwatch from the exact click moment)
      upsertTimer(taskId, (prev) => ({
        ...prev,
        taskId,
        runningEntryId: tempId,
        isRunning: true,
        baseSeconds: optimisticBase,
        lastSyncedAt: clickNowMs,
        serverStartedAtMs: null,
        estimatedHours: estimatedHours ?? prev.estimatedHours,
        startedBy: user.id,
      }));

      // 2. Move task to in_progress & close any lingering open entry for this user/task before creating a fresh one
      const statusUpdatePromise = supabase
        .from('tasks')
        .update({ status: 'in_progress' })
        .eq('id', taskId);

      // Fetch exact closed seconds BEFORE inserting the new entry (never double counts the new entry!)
      const breakdownBefore = await fetchTaskTimerBreakdown(taskId);
      const accurateBaseSeconds =
        breakdownBefore.openEntries.length === 0
          ? breakdownBefore.totalCompletedSeconds
          : breakdownBefore.closedSeconds;

      upsertTimer(taskId, (prev) => {
        if (prev.isRunning && prev.runningEntryId === tempId) {
          return { ...prev, baseSeconds: accurateBaseSeconds };
        }
        return prev;
      });

      await statusUpdatePromise;

      // 3. Insert time entry letting Postgres set `started_at DEFAULT NOW()` (eliminates client clock skew!)
      const beforeInsertMs = Date.now();
      let insertResult = await (supabase as any)
        .from('task_time_entries')
        .insert([
          {
            task_id: taskId,
            user_id: user.id,
          },
        ])
        .select('id, started_at, ended_at')
        .single();

      // If RLS blocked insert because this is a self-created task missing a task_assignees row, add assignee & retry once
      if (insertResult.error && (insertResult.error.code === '42501' || String(insertResult.error.message || '').toLowerCase().includes('row-level security'))) {
        try {
          await supabase.from('task_assignees').insert([{ task_id: taskId, user_id: user.id }]);
          insertResult = await (supabase as any)
            .from('task_time_entries')
            .insert([{ task_id: taskId, user_id: user.id }])
            .select('id, started_at, ended_at')
            .single();
        } catch {
          // Proceed with original error handling below
        }
      }

      const afterInsertMs = Date.now();
      const { data: timeEntry, error } = insertResult;

      if (error || !timeEntry) {
        setTimers((prev) => {
          const next = new Map(prev);
          const current = next.get(taskId);
          if (current && current.runningEntryId === tempId) {
            next.delete(taskId);
          }
          return next;
        });
        throw error || new Error('Failed to create time entry');
      }

      // Calibrate client-vs-server clock offset using the Postgres server's `started_at` timestamp
      const serverStartedMs = new Date(timeEntry.started_at).getTime();
      const midpointClientMs = Math.round((beforeInsertMs + afterInsertMs) / 2);
      if (!Number.isNaN(serverStartedMs)) {
        serverClockOffsetMsRef.current = serverStartedMs - midpointClientMs;
      }

      // Check if user stopped or completed the task while the insert was in flight
      let wasStopped = false;
      setTimers((prev) => {
        const current = prev.get(taskId);
        const isStillRunning = current?.isRunning && current.runningEntryId === tempId;
        if (!isStillRunning) {
          wasStopped = true;
          return prev;
        }
        const next = new Map(prev);
        next.set(taskId, {
          ...current,
          runningEntryId: timeEntry.id,
          serverStartedAtMs: Number.isNaN(serverStartedMs) ? null : serverStartedMs,
        });
        return next;
      });

      if (wasStopped) {
        // User stopped/completed before insert resolved — finalize immediately using calibrated server clock
        await (supabase as any)
          .from('task_time_entries')
          .update({ ended_at: getAlignedServerNowIso(serverStartedMs) })
          .eq('id', timeEntry.id);

        const refreshed = await fetchTaskSpentSeconds(taskId);
        updateSpentSeconds(taskId, refreshed);
        void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      }
    } catch (error) {
      console.error('Error starting timer:', error);
    }
  };

  /**
   * Stops/finalizes ANY open time entries for a task (both locally tracked and any still-open DB rows).
   * Always call this when stopping a timer OR when a task is completed / submitted with proof / approved.
   */
  const finalizeTaskTimers = useCallback(
    async (taskId: string) => {
      const timer = timers.get(taskId);
      const nowMs = Date.now();

      if (timer?.isRunning) {
        const immediateTotal = timer.baseSeconds + computeElapsedSeconds(timer.lastSyncedAt, nowMs);
        updateSpentSeconds(taskId, immediateTotal);
        setTimers((prev) => {
          const next = new Map(prev);
          next.delete(taskId);
          return next;
        });
      }

      try {
        // Finalize the specific running entry if we have its real DB id
        if (timer?.runningEntryId && !timer.runningEntryId.startsWith('temp-')) {
          await (supabase as any)
            .from('task_time_entries')
            .update({ ended_at: getAlignedServerNowIso(timer.serverStartedAtMs) })
            .eq('id', timer.runningEntryId)
            .is('ended_at', null);
        }

        // Also close any other open entries for this task (e.g., from another tab or proof submission)
        const { data: openRows } = await (supabase as any)
          .from('task_time_entries')
          .select('id, started_at')
          .eq('task_id', taskId)
          .is('ended_at', null);

        if (Array.isArray(openRows) && openRows.length > 0) {
          await Promise.all(
            openRows.map((row: { id: string; started_at: string }) => {
              const rowStartMs = new Date(row.started_at).getTime();
              return (supabase as any)
                .from('task_time_entries')
                .update({ ended_at: getAlignedServerNowIso(rowStartMs) })
                .eq('id', row.id)
                .is('ended_at', null);
            }),
          );
        }

        // Refresh exact ground-truth closed duration and update tasks query cache
        const finalSeconds = await fetchTaskSpentSeconds(taskId);
        updateSpentSeconds(taskId, finalSeconds);
        void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      } catch (error) {
        console.error('Error finalizing task timers:', error);
      }
    },
    [fetchTaskSpentSeconds, queryClient, timers, updateSpentSeconds],
  );

  const stopTimer = async (taskId: string) => {
    await finalizeTaskTimers(taskId);
  };

  const getTimerState = (taskId: string): TimerState | null => timers.get(taskId) || null;

  const getTotalSeconds = (taskId: string, fallbackSeconds = 0): number => {
    const timer = timers.get(taskId);

    // When running, ALWAYS use `timer.baseSeconds` (even when 0!) + live client stopwatch elapsed.
    // Using `timer.baseSeconds` directly avoids double-counting when baseSeconds === 0.
    if (timer?.isRunning) {
      const elapsed = computeElapsedSeconds(timer.lastSyncedAt, Date.now());
      return Math.max(0, Math.floor(timer.baseSeconds + elapsed));
    }

    // When stopped, prefer the freshest locally finalized total if present; otherwise use task fallbackSeconds.
    if (spentSecondsMap.has(taskId)) {
      return Math.max(0, Math.floor(spentSecondsMap.get(taskId) ?? 0));
    }

    return Math.max(0, Math.floor(fallbackSeconds || 0));
  };

  const getFormattedTime = (taskId: string, fallbackSeconds = 0): string =>
    formatTimerSeconds(getTotalSeconds(taskId, fallbackSeconds));

  const getRemainingTime = (
    taskId: string,
    estimatedHours?: number | null,
    fallbackSeconds = 0,
  ): number | null => {
    const estimate = estimatedHours ?? timers.get(taskId)?.estimatedHours;
    if (!estimate) return null;
    const totalSeconds = getTotalSeconds(taskId, fallbackSeconds);
    const estimatedSeconds = estimate * 3600;
    return Math.max(0, estimatedSeconds - totalSeconds);
  };

  const isTimerRunning = (taskId: string): boolean => timers.get(taskId)?.isRunning ?? false;

  useEffect(() => {
    const loadRunningTimers = async () => {
      if (!user) return;

      try {
        const { data: runningEntries, error } = await (supabase as any)
          .from('task_time_entries')
          .select(
            `
            id,
            task_id,
            user_id,
            ended_at,
            started_at,
            tasks!inner(id, status, estimated_hours)
          `,
          )
          .is('ended_at', null)
          .order('started_at', { ascending: false });

        if (error) {
          console.error('Error loading running timers:', error);
          return;
        }

        // Ignore open entries belonging to already-completed or cancelled tasks
        const activeRunningEntries = (runningEntries || []).filter(
          (entry: any) => !['completed', 'cancelled'].includes(entry.tasks?.status),
        );

        const taskIds = Array.from(new Set(activeRunningEntries.map((entry: any) => entry.task_id as string)));
        const closedBaseByTask = new Map<string, number>();
        const summaryByTask = new Map<string, number>();

        if (taskIds.length > 0) {
          const [allEntriesRes, summariesRes] = await Promise.all([
            (supabase as any)
              .from('task_time_entries')
              .select('id, task_id, user_id, started_at, ended_at')
              .in('task_id', taskIds),
            (supabase as any)
              .from('v_task_time_summary')
              .select('task_id, spent_seconds')
              .in('task_id', taskIds),
          ]);

          const entriesByTask = new Map<string, RawTimeEntry[]>();
          for (const row of (allEntriesRes.data || []) as RawTimeEntry[]) {
            const list = entriesByTask.get(row.task_id);
            if (list) list.push(row);
            else entriesByTask.set(row.task_id, [row]);
          }
          entriesByTask.forEach((list, tid) => {
            closedBaseByTask.set(tid, sumClosedEntrySeconds(list));
          });

          for (const curr of (summariesRes.data || []) as Array<{ task_id: string; spent_seconds: number | null }>) {
            summaryByTask.set(curr.task_id, curr.spent_seconds ? Math.max(0, Number(curr.spent_seconds)) : 0);
          }
        }

        // Most recent active running entry per task
        const timersByTask = new Map<string, any>();
        activeRunningEntries.forEach((entry: any) => {
          const existing = timersByTask.get(entry.task_id);
          if (!existing || new Date(entry.started_at) > new Date(existing.started_at)) {
            timersByTask.set(entry.task_id, entry);
          }
        });

        setTimers((prev) => {
          const next = new Map(prev);
          const currentTaskIds = new Set(timersByTask.keys());
          prev.forEach((timer, taskId) => {
            if (!currentTaskIds.has(taskId) && !timer.runningEntryId?.startsWith('temp-')) {
              next.delete(taskId);
            }
          });

          timersByTask.forEach((entry, taskId) => {
            const existing = prev.get(taskId);
            const isTempMatching =
              existing?.runningEntryId?.startsWith('temp-') && existing.startedBy === entry.user_id;
            const isRealMatching = existing?.runningEntryId === entry.id;

            if (existing && existing.isRunning && (isRealMatching || isTempMatching)) {
              const serverStartedMs = new Date(entry.started_at).getTime();
              next.set(taskId, {
                ...existing,
                runningEntryId: entry.id,
                serverStartedAtMs: Number.isNaN(serverStartedMs) ? existing.serverStartedAtMs : serverStartedMs,
                estimatedHours: entry.tasks?.estimated_hours ?? existing.estimatedHours,
              });
              return;
            }

            const serverStartedMs = new Date(entry.started_at).getTime();
            const closedBase = closedBaseByTask.get(taskId) ?? 0;
            const serverTotal = summaryByTask.get(taskId);

            // Compute actual elapsed of the currently running session entirely on Postgres server clock:
            //   runningElapsed = serverTotal - closedBase
            // This eliminates ANY client PC vs server clock offset!
            let runningElapsedSec = 0;
            if (typeof serverTotal === 'number') {
              runningElapsedSec = Math.max(0, serverTotal - closedBase);
              if (!Number.isNaN(serverStartedMs)) {
                const impliedServerNowMs = serverStartedMs + runningElapsedSec * 1000;
                serverClockOffsetMsRef.current = impliedServerNowMs - Date.now();
              }
            } else if (!Number.isNaN(serverStartedMs)) {
              runningElapsedSec = computeElapsedSeconds(serverStartedMs, Date.now() + serverClockOffsetMsRef.current);
            }

            // Anchor client monotonic start so `Date.now() - lastSyncedAt` ticks cleanly from `runningElapsedSec`
            const clientAnchorMs = Date.now() - runningElapsedSec * 1000;

            next.set(taskId, {
              taskId,
              runningEntryId: entry.id,
              isRunning: true,
              baseSeconds: closedBase,
              lastSyncedAt: clientAnchorMs,
              serverStartedAtMs: Number.isNaN(serverStartedMs) ? null : serverStartedMs,
              estimatedHours: entry.tasks?.estimated_hours ?? null,
              startedBy: entry.user_id,
            });
          });

          return next;
        });
      } catch (error) {
        console.error('Error loading running timers:', error);
      }
    };

    void loadRunningTimers();

    const refreshInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadRunningTimers();
      }
    }, 60_000);

    return () => {
      clearInterval(refreshInterval);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel('realtime-task-time-entries')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'task_time_entries' },
        async (payload) => {
          if (payload.new.ended_at) return;
          const taskId = payload.new.task_id as string;
          const serverStartedMs = new Date(payload.new.started_at as string).getTime();
          const userId = payload.new.user_id as string;

          if (userId === user.id) {
            setTimers((prev) => {
              const timer = prev.get(taskId);
              if (timer && timer.runningEntryId?.startsWith('temp-')) {
                const next = new Map(prev);
                next.set(taskId, {
                  ...timer,
                  runningEntryId: payload.new.id as string,
                  serverStartedAtMs: Number.isNaN(serverStartedMs) ? timer.serverStartedAtMs : serverStartedMs,
                });
                return next;
              }
              return prev;
            });
            return;
          }

          const breakdown = await fetchTaskTimerBreakdown(taskId);
          const runningElapsedSec =
            breakdown.rawSummary !== null
              ? Math.max(0, breakdown.rawSummary - breakdown.closedSeconds)
              : 0;
          const clientAnchorMs = Date.now() - runningElapsedSec * 1000;

          setTimers((prev) => {
            const next = new Map(prev);
            const existing = next.get(taskId) || INITIAL_TIMER_STATE(taskId);
            next.set(taskId, {
              ...existing,
              taskId,
              runningEntryId: payload.new.id as string,
              isRunning: true,
              baseSeconds: breakdown.closedSeconds,
              lastSyncedAt: clientAnchorMs,
              serverStartedAtMs: Number.isNaN(serverStartedMs) ? null : serverStartedMs,
              startedBy: userId,
            });
            return next;
          });
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'task_time_entries' },
        async (payload) => {
          const taskId = payload.new.task_id as string;
          const userId = payload.new.user_id as string;
          const isRunning = !payload.new.ended_at;

          if (userId === user.id && !isRunning) {
            return;
          }

          if (isRunning) {
            let alreadyRunningAndSynced = false;
            setTimers((prev) => {
              const existing = prev.get(taskId);
              const isTempMatching =
                existing?.runningEntryId?.startsWith('temp-') && existing.startedBy === userId;
              const isRealMatching = existing?.runningEntryId === payload.new.id;

              if (existing && existing.isRunning && (isRealMatching || isTempMatching)) {
                alreadyRunningAndSynced = true;
                const next = new Map(prev);
                next.set(taskId, {
                  ...existing,
                  runningEntryId: payload.new.id as string,
                });
                return next;
              }
              return prev;
            });

            if (alreadyRunningAndSynced) return;

            const serverStartedMs = new Date(payload.new.started_at as string).getTime();
            const breakdown = await fetchTaskTimerBreakdown(taskId);
            const runningElapsedSec =
              breakdown.rawSummary !== null
                ? Math.max(0, breakdown.rawSummary - breakdown.closedSeconds)
                : 0;
            const clientAnchorMs = Date.now() - runningElapsedSec * 1000;

            setTimers((prev) => {
              const next = new Map(prev);
              const existing = next.get(taskId) || INITIAL_TIMER_STATE(taskId);
              next.set(taskId, {
                ...existing,
                taskId,
                runningEntryId: payload.new.id as string,
                isRunning: true,
                baseSeconds: breakdown.closedSeconds,
                lastSyncedAt: clientAnchorMs,
                serverStartedAtMs: Number.isNaN(serverStartedMs) ? null : serverStartedMs,
                startedBy: userId,
              });
              return next;
            });
          } else {
            const finalSeconds = await fetchTaskSpentSeconds(taskId);
            updateSpentSeconds(taskId, finalSeconds);

            setTimers((prev) => {
              const next = new Map(prev);
              const timer = next.get(taskId);
              if (timer && (userId === user.id || timer.runningEntryId === payload.new.id)) {
                next.delete(taskId);
              }
              return next;
            });
          }
        },
      );

    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
    }
    channelRef.current = channel;
    channel.subscribe();

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [fetchTaskSpentSeconds, fetchTaskTimerBreakdown, updateSpentSeconds, user?.id]);

  const contextValue = useMemo(
    () => ({
      getTimerState,
      getTotalSeconds,
      getFormattedTime,
      getRemainingTime,
      isTimerRunning,
      startTimer,
      stopTimer,
      finalizeTaskTimers,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timers, spentSecondsMap, user, finalizeTaskTimers],
  );

  return (
    <TimerContext.Provider value={contextValue}>
      {children}
    </TimerContext.Provider>
  );
};

export const useTimer = () => {
  const context = useContext(TimerContext);
  if (!context) {
    throw new Error('useTimer must be used within a TimerProvider');
  }
  return context;
};
