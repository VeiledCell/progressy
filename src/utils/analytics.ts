import {
  BlockRunStat,
  Recommendation,
  RunRecord,
  Schedule,
  TimerBlock,
} from '../types';
import { createId, formatHumanDuration } from './format';

export interface OverallAnalytics {
  totalRuns: number;
  completedRuns: number;
  totalActiveSec: number;
  totalPauses: number;
  avgPausesPerRun: number;
  avgAdherenceScore: number;
  avgPausedSecPerRun: number;
  streakDays: number;
  mostPausedBlock: { label: string; avgPauses: number; scheduleName: string } | null;
  bestTimeOfDay: { label: string; avgPauses: number; runs: number } | null;
}

export interface BlockFrictionSummary {
  blockId: string;
  label: string;
  color: TimerBlock['color'];
  runsSeen: number;
  avgPauses: number;
  avgPausedSec: number;
  totalRestarts: number;
  skipRate: number;
  completionRate: number;
  avgActualSec: number;
  plannedSec: number;
}

export function computeAdherenceScore(blockStats: BlockRunStat[]): number {
  if (blockStats.length === 0) return 100;
  const completedCount = blockStats.filter((b) => b.completed).length;
  const completionComponent = (completedCount / blockStats.length) * 65;

  const totalPauses = blockStats.reduce((s, b) => s + b.pauseCount, 0);
  const totalRestarts = blockStats.reduce((s, b) => s + b.restartCount, 0);
  const totalSkips = blockStats.filter((b) => b.skipped).length;

  const penalty = Math.min(35, totalPauses * 4.5 + totalRestarts * 6 + totalSkips * 8);
  return Math.max(0, Math.min(100, Math.round(completionComponent + (35 - penalty))));
}

function computeStreakDays(runs: RunRecord[]): number {
  if (runs.length === 0) return 0;
  const dayKeys = new Set(
    runs.map((r) => {
      const d = new Date(r.startedAt);
      return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    })
  );
  let streak = 0;
  const cursor = new Date();
  for (let i = 0; i < 365; i++) {
    const key = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
    if (dayKeys.has(key)) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else if (i === 0) {
      // Allow streak to continue if user hasn't run today yet, check yesterday
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export function computeOverallAnalytics(runs: RunRecord[]): OverallAnalytics {
  if (runs.length === 0) {
    return {
      totalRuns: 0,
      completedRuns: 0,
      totalActiveSec: 0,
      totalPauses: 0,
      avgPausesPerRun: 0,
      avgAdherenceScore: 0,
      avgPausedSecPerRun: 0,
      streakDays: 0,
      mostPausedBlock: null,
      bestTimeOfDay: null,
    };
  }

  const totalRuns = runs.length;
  const completedRuns = runs.filter((r) => r.status === 'completed').length;
  const totalActiveSec = runs.reduce((s, r) => s + r.actualActiveSec, 0);
  const totalPauses = runs.reduce((s, r) => s + r.totalPauses, 0);
  const totalPausedSec = runs.reduce((s, r) => s + r.totalPausedSec, 0);
  const avgAdherenceScore = Math.round(
    runs.reduce((s, r) => s + r.adherenceScore, 0) / totalRuns
  );

  // Aggregate pauses per block label
  const blockAgg = new Map<
    string,
    { label: string; scheduleName: string; pauses: number; count: number }
  >();
  runs.forEach((run) => {
    run.blockStats.forEach((b) => {
      const key = `${run.scheduleId}::${b.label}`;
      const existing = blockAgg.get(key) || {
        label: b.label,
        scheduleName: run.scheduleName,
        pauses: 0,
        count: 0,
      };
      existing.pauses += b.pauseCount;
      existing.count += 1;
      blockAgg.set(key, existing);
    });
  });

  let mostPausedBlock: OverallAnalytics['mostPausedBlock'] = null;
  blockAgg.forEach((val) => {
    const avg = val.pauses / val.count;
    if (avg > 0 && (!mostPausedBlock || avg > mostPausedBlock.avgPauses)) {
      mostPausedBlock = {
        label: val.label,
        avgPauses: Number(avg.toFixed(1)),
        scheduleName: val.scheduleName,
      };
    }
  });

  // Time of day buckets
  const buckets: Record<string, { label: string; pauses: number; runs: number }> = {
    morning: { label: 'Morning (5am–12pm)', pauses: 0, runs: 0 },
    afternoon: { label: 'Afternoon (12pm–5pm)', pauses: 0, runs: 0 },
    evening: { label: 'Evening (5pm–11pm)', pauses: 0, runs: 0 },
  };
  runs.forEach((r) => {
    const hr = new Date(r.startedAt).getHours();
    const bucket = hr < 12 ? buckets.morning : hr < 17 ? buckets.afternoon : buckets.evening;
    bucket.pauses += r.totalPauses;
    bucket.runs += 1;
  });

  let bestTimeOfDay: OverallAnalytics['bestTimeOfDay'] = null;
  Object.values(buckets).forEach((b) => {
    if (b.runs === 0) return;
    const avgPauses = Number((b.pauses / b.runs).toFixed(1));
    if (!bestTimeOfDay || avgPauses < bestTimeOfDay.avgPauses) {
      bestTimeOfDay = { label: b.label, avgPauses, runs: b.runs };
    }
  });

  return {
    totalRuns,
    completedRuns,
    totalActiveSec,
    totalPauses,
    avgPausesPerRun: Number((totalPauses / totalRuns).toFixed(1)),
    avgAdherenceScore,
    avgPausedSecPerRun: Math.round(totalPausedSec / totalRuns),
    streakDays: computeStreakDays(runs),
    mostPausedBlock,
    bestTimeOfDay,
  };
}

export function computeBlockFriction(
  schedule: Schedule,
  runs: RunRecord[]
): BlockFrictionSummary[] {
  const schedRuns = runs.filter((r) => r.scheduleId === schedule.id);
  return schedule.blocks.map((block) => {
    const matching: BlockRunStat[] = [];
    schedRuns.forEach((r) => {
      const stat = r.blockStats.find(
        (b) => b.blockId === block.id || b.label === block.label
      );
      if (stat) matching.push(stat);
    });
    const count = matching.length;
    if (count === 0) {
      return {
        blockId: block.id,
        label: block.label,
        color: block.color,
        runsSeen: 0,
        avgPauses: 0,
        avgPausedSec: 0,
        totalRestarts: 0,
        skipRate: 0,
        completionRate: 0,
        avgActualSec: 0,
        plannedSec: block.durationSec,
      };
    }

    const totalPauses = matching.reduce((s, m) => s + m.pauseCount, 0);
    const totalPausedSec = matching.reduce((s, m) => s + m.pausedSec, 0);
    const totalRestarts = matching.reduce((s, m) => s + m.restartCount, 0);
    const skips = matching.filter((m) => m.skipped).length;
    const completed = matching.filter((m) => m.completed).length;
    const avgActualSec = Math.round(
      matching.reduce((s, m) => s + m.actualElapsedSec, 0) / count
    );

    return {
      blockId: block.id,
      label: block.label,
      color: block.color,
      runsSeen: count,
      avgPauses: Number((totalPauses / count).toFixed(1)),
      avgPausedSec: Math.round(totalPausedSec / count),
      totalRestarts,
      skipRate: Math.round((skips / count) * 100),
      completionRate: Math.round((completed / count) * 100),
      avgActualSec,
      plannedSec: block.durationSec,
    };
  });
}

export function generateRecommendations(
  schedules: Schedule[],
  runs: RunRecord[],
  focusScheduleId?: string
): Recommendation[] {
  const recs: Recommendation[] = [];
  const targetSchedules = focusScheduleId
    ? schedules.filter((s) => s.id === focusScheduleId)
    : schedules;

  targetSchedules.forEach((schedule) => {
    const schedRuns = runs.filter((r) => r.scheduleId === schedule.id);
    if (schedRuns.length === 0) return;

    const frictions = computeBlockFriction(schedule, runs);

    frictions.forEach((f, idx) => {
      if (f.runsSeen === 0) return;

      // 1. High pause count on a long focus block -> split with a break
      if (f.avgPauses >= 2 && f.plannedSec >= 25 * 60) {
        recs.push({
          id: `rec-split-${schedule.id}-${f.blockId}`,
          scheduleId: schedule.id,
          blockId: f.blockId,
          severity: 'high',
          title: `Split "${f.label}" into two shorter sprints`,
          description: `You paused "${f.label}" an average of ${f.avgPauses}× per run (avg ${formatHumanDuration(
            f.avgPausedSec
          )} paused). Splitting this ${formatHumanDuration(
            f.plannedSec
          )} block with a 5-minute breather will reduce mid-block interruptions.`,
          metricLabel: `${f.avgPauses} avg pauses`,
          actionType: 'split_block',
          actionLabel: 'Split + Add 5m Break',
        });
      } else if (f.avgPauses >= 1.5 && f.avgPausedSec >= 90) {
        // 2. Moderate pauses -> add a buffer break after
        recs.push({
          id: `rec-break-${schedule.id}-${f.blockId}`,
          scheduleId: schedule.id,
          blockId: f.blockId,
          severity: 'medium',
          title: `Insert a 5m buffer after "${f.label}"`,
          description: `"${f.label}" accumulates ~${formatHumanDuration(
            f.avgPausedSec
          )} of pause time per run. Adding a dedicated buffer block absorbs transitions without breaking focus.`,
          metricLabel: `${formatHumanDuration(f.avgPausedSec)} paused`,
          actionType: 'add_break_after',
          actionLabel: 'Add 5m Buffer Block',
          suggestedValueSec: 5 * 60,
        });
      }

      // 3. Frequent skips -> shorten block
      if (f.skipRate >= 40 && f.plannedSec >= 120) {
        const suggested = Math.max(60, Math.round((f.avgActualSec || f.plannedSec * 0.7) / 60) * 60);
        if (suggested < f.plannedSec) {
          recs.push({
            id: `rec-shorten-${schedule.id}-${f.blockId}`,
            scheduleId: schedule.id,
            blockId: f.blockId,
            severity: 'medium',
            title: `Trim "${f.label}" to ${formatHumanDuration(suggested)}`,
            description: `You skipped "${f.label}" in ${f.skipRate}% of runs. Trimming it from ${formatHumanDuration(
              f.plannedSec
            )} to ${formatHumanDuration(suggested)} keeps momentum high.`,
            metricLabel: `${f.skipRate}% skipped`,
            actionType: 'shorten_block',
            actionLabel: `Set to ${formatHumanDuration(suggested)}`,
            suggestedValueSec: suggested,
          });
        }
      }

      // 4. First block restarted repeatedly -> add warm-up
      if (idx === 0 && f.totalRestarts >= 1 && schedule.blocks[0].category !== 'prep') {
        recs.push({
          id: `rec-warmup-${schedule.id}`,
          scheduleId: schedule.id,
          blockId: f.blockId,
          severity: 'medium',
          title: `Add a 3-minute Launch Ramp to "${schedule.name}"`,
          description: `You restarted the opening block ${f.totalRestarts}× across recent runs. A short prep timer lets you settle in before the main sprint begins.`,
          metricLabel: `${f.totalRestarts} restarts`,
          actionType: 'add_warmup',
          actionLabel: 'Prepend 3m Prep Block',
          suggestedValueSec: 3 * 60,
        });
      }
    });

    // 5. Positive consistency recommendation
    const recentAvgScore =
      schedRuns.slice(0, 3).reduce((s, r) => s + r.adherenceScore, 0) /
      Math.min(3, schedRuns.length);
    const recentAvgPauses =
      schedRuns.slice(0, 3).reduce((s, r) => s + r.totalPauses, 0) /
      Math.min(3, schedRuns.length);

    if (recentAvgScore >= 85 && recentAvgPauses <= 1) {
      recs.push({
        id: `rec-positive-${schedule.id}`,
        scheduleId: schedule.id,
        severity: 'positive',
        title: `Strong momentum on "${schedule.name}"`,
        description: `Averaging ${Math.round(
          recentAvgScore
        )}% adherence with only ${recentAvgPauses.toFixed(
          1
        )} pauses per run. You can safely extend your core focus blocks by 5 minutes if you want deeper flow.`,
        metricLabel: `${Math.round(recentAvgScore)}% adherence`,
        actionType: 'info_only',
      });
    }
  });

  // Sort high -> medium -> positive
  const order = { high: 0, medium: 1, positive: 2 };
  recs.sort((a, b) => order[a.severity] - order[b.severity]);

  if (recs.length === 0) {
    recs.push({
      id: 'rec-start',
      severity: 'positive',
      title: 'Run a schedule to unlock tailored insights',
      description:
        'progressy tracks pauses, delays, restarts, and timing consistency on every run, then suggests exact schedule adjustments for your next session.',
      metricLabel: 'Ready to learn',
      actionType: 'info_only',
    });
  }

  return recs;
}

export function applyRecommendationToSchedule(
  schedule: Schedule,
  rec: Recommendation
): Schedule {
  const blocks = [...schedule.blocks];
  const idx = rec.blockId ? blocks.findIndex((b) => b.id === rec.blockId) : -1;

  if (rec.actionType === 'split_block' && idx >= 0) {
    const target = blocks[idx];
    const halfSec = Math.max(60, Math.round(target.durationSec / 2 / 60) * 60);
    const part1: TimerBlock = {
      ...target,
      label: `${target.label} (Part 1)`,
      durationSec: halfSec,
    };
    const breather: TimerBlock = {
      id: createId('b'),
      label: 'Micro-Reset Break',
      durationSec: 5 * 60,
      category: 'break',
      color: 'emerald',
      alertMode: target.alertMode,
      ringtone: 'softTap',
      notes: 'Auto-suggested breather to reduce mid-sprint pauses.',
      autoAdvance: true,
    };
    const part2: TimerBlock = {
      ...target,
      id: createId('b'),
      label: `${target.label} (Part 2)`,
      durationSec: halfSec,
    };
    blocks.splice(idx, 1, part1, breather, part2);
  } else if (rec.actionType === 'add_break_after' && idx >= 0) {
    const breather: TimerBlock = {
      id: createId('b'),
      label: 'Transition Buffer',
      durationSec: rec.suggestedValueSec || 5 * 60,
      category: 'break',
      color: 'emerald',
      alertMode: 'both',
      ringtone: 'softTap',
      notes: 'Buffer added from progressy analytics.',
      autoAdvance: true,
    };
    blocks.splice(idx + 1, 0, breather);
  } else if (rec.actionType === 'shorten_block' && idx >= 0 && rec.suggestedValueSec) {
    blocks[idx] = {
      ...blocks[idx],
      durationSec: rec.suggestedValueSec,
    };
  } else if (rec.actionType === 'add_warmup') {
    const warmup: TimerBlock = {
      id: createId('b'),
      label: 'Launch Ramp & Setup',
      durationSec: rec.suggestedValueSec || 3 * 60,
      category: 'prep',
      color: 'cyan',
      alertMode: 'both',
      ringtone: 'chime',
      notes: 'Clear distractions and set intention before block 1.',
      autoAdvance: true,
    };
    blocks.unshift(warmup);
  }

  return {
    ...schedule,
    blocks,
    updatedAt: Date.now(),
  };
}

export function createSampleStarterRuns(): RunRecord[] {
  const now = Date.now();
  const run1Start = now - 86400000 * 2 - 7200000;
  const run2Start = now - 86400000 * 1 - 7400000;

  return [
    {
      id: 'run-sample-2',
      scheduleId: 'sched-deep-work-2h',
      scheduleName: '2-Hour Deep Work Block',
      startedAt: run2Start,
      endedAt: run2Start + 7480000,
      completedBlocks: 5,
      totalBlocks: 5,
      plannedTotalSec: 7200,
      actualActiveSec: 7160,
      totalPauses: 3,
      totalPausedSec: 320,
      totalRestarts: 0,
      totalJumps: 0,
      adherenceScore: 86,
      status: 'completed',
      blockStats: [
        {
          blockId: 'b-dw-1',
          label: 'Setup & Top-3 Priorities',
          color: 'cyan',
          category: 'prep',
          plannedSec: 600,
          actualElapsedSec: 600,
          pauseCount: 0,
          pausedSec: 0,
          restartCount: 0,
          skipped: false,
          completed: true,
          jumpedIntoCount: 0,
        },
        {
          blockId: 'b-dw-2',
          label: 'Deep Focus Sprint 1',
          color: 'indigo',
          category: 'focus',
          plannedSec: 2700,
          actualElapsedSec: 2700,
          pauseCount: 1,
          pausedSec: 85,
          restartCount: 0,
          skipped: false,
          completed: true,
          jumpedIntoCount: 0,
        },
        {
          blockId: 'b-dw-3',
          label: 'Active Reset & Hydrate',
          color: 'emerald',
          category: 'break',
          plannedSec: 600,
          actualElapsedSec: 600,
          pauseCount: 0,
          pausedSec: 0,
          restartCount: 0,
          skipped: false,
          completed: true,
          jumpedIntoCount: 0,
        },
        {
          blockId: 'b-dw-4',
          label: 'Deep Focus Sprint 2',
          color: 'violet',
          category: 'focus',
          plannedSec: 2700,
          actualElapsedSec: 2660,
          pauseCount: 2,
          pausedSec: 235,
          restartCount: 0,
          skipped: false,
          completed: true,
          jumpedIntoCount: 0,
        },
        {
          blockId: 'b-dw-5',
          label: 'Wrap-Up & Capture Next Steps',
          color: 'amber',
          category: 'review',
          plannedSec: 600,
          actualElapsedSec: 600,
          pauseCount: 0,
          pausedSec: 0,
          restartCount: 0,
          skipped: false,
          completed: true,
          jumpedIntoCount: 0,
        },
      ],
    },
    {
      id: 'run-sample-1',
      scheduleId: 'sched-deep-work-2h',
      scheduleName: '2-Hour Deep Work Block',
      startedAt: run1Start,
      endedAt: run1Start + 7650000,
      completedBlocks: 4,
      totalBlocks: 5,
      plannedTotalSec: 7200,
      actualActiveSec: 6900,
      totalPauses: 5,
      totalPausedSec: 510,
      totalRestarts: 1,
      totalJumps: 1,
      adherenceScore: 68,
      status: 'completed',
      blockStats: [
        {
          blockId: 'b-dw-1',
          label: 'Setup & Top-3 Priorities',
          color: 'cyan',
          category: 'prep',
          plannedSec: 600,
          actualElapsedSec: 600,
          pauseCount: 1,
          pausedSec: 45,
          restartCount: 0,
          skipped: false,
          completed: true,
          jumpedIntoCount: 0,
        },
        {
          blockId: 'b-dw-2',
          label: 'Deep Focus Sprint 1',
          color: 'indigo',
          category: 'focus',
          plannedSec: 2700,
          actualElapsedSec: 2700,
          pauseCount: 1,
          pausedSec: 120,
          restartCount: 1,
          skipped: false,
          completed: true,
          jumpedIntoCount: 0,
        },
        {
          blockId: 'b-dw-3',
          label: 'Active Reset & Hydrate',
          color: 'emerald',
          category: 'break',
          plannedSec: 600,
          actualElapsedSec: 600,
          pauseCount: 0,
          pausedSec: 0,
          restartCount: 0,
          skipped: false,
          completed: true,
          jumpedIntoCount: 0,
        },
        {
          blockId: 'b-dw-4',
          label: 'Deep Focus Sprint 2',
          color: 'violet',
          category: 'focus',
          plannedSec: 2700,
          actualElapsedSec: 2700,
          pauseCount: 3,
          pausedSec: 345,
          restartCount: 0,
          skipped: false,
          completed: true,
          jumpedIntoCount: 0,
        },
        {
          blockId: 'b-dw-5',
          label: 'Wrap-Up & Capture Next Steps',
          color: 'amber',
          category: 'review',
          plannedSec: 600,
          actualElapsedSec: 300,
          pauseCount: 0,
          pausedSec: 0,
          restartCount: 0,
          skipped: true,
          completed: false,
          jumpedIntoCount: 0,
        },
      ],
    },
  ];
}
