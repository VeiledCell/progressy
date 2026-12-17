import { useCallback, useEffect, useRef, useState } from 'react';
import { AppSettings, BlockRunStat, RunRecord, Schedule } from '../types';
import { computeAdherenceScore } from '../utils/analytics';
import {
  buildVoicePromptSpeech,
  createWakeLockController,
  playPromptReadyTone,
  speakAnnouncement,
  stopAllSpeech,
  triggerBlockAlert,
  unlockAudioEngine,
} from '../utils/audio';
import { createId, formatSpokenDuration } from '../utils/format';
import {
  isVoiceRecognitionSupported,
  startVoiceCommandListener,
  VoiceListenerHandle,
} from '../utils/voicePrompt';

export type RunnerStatus = 'idle' | 'running' | 'paused' | 'prompting' | 'completed';

export interface AlertBannerState {
  id: string;
  finishedLabel: string;
  nextLabel: string | null;
  message: string;
  timestamp: number;
}

export interface VoicePromptState {
  finishedIndex: number;
  finishedLabel: string;
  nextLabel: string;
  delaySec: number;
  windowSec: number;
  secondsLeft: number;
  phase: 'speaking' | 'listening';
  micSupported: boolean;
  micStatus: 'idle' | 'listening' | 'denied' | 'unsupported' | 'ended';
  transcript: string;
}

export interface RunnerState {
  status: RunnerStatus;
  currentIndex: number;
  remainingSec: number;
  currentBlockPlannedSec: number;
  startedAt: number | null;
  totalPauses: number;
  totalPausedSec: number;
  totalRestarts: number;
  totalJumps: number;
  totalDelays: number;
  blockStats: BlockRunStat[];
  lastAlert: AlertBannerState | null;
  voicePrompt: VoicePromptState | null;
  completedRun: RunRecord | null;
  wakeLockActive: boolean;
}

function buildInitialBlockStats(schedule: Schedule): BlockRunStat[] {
  return schedule.blocks.map((b) => ({
    blockId: b.id,
    label: b.label,
    color: b.color,
    category: b.category,
    plannedSec: b.durationSec,
    actualElapsedSec: 0,
    pauseCount: 0,
    pausedSec: 0,
    restartCount: 0,
    delayCount: 0,
    delayedSec: 0,
    skipped: false,
    completed: false,
    jumpedIntoCount: 0,
  }));
}

export function useScheduleRunner(
  schedule: Schedule,
  settings: AppSettings,
  onRunComplete: (record: RunRecord) => void
) {
  const firstDuration = schedule.blocks[0]?.durationSec ?? 60;

  const [status, setStatus] = useState<RunnerStatus>('idle');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSec, setRemainingSec] = useState(firstDuration);
  const [currentBlockPlannedSec, setCurrentBlockPlannedSec] = useState(firstDuration);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [blockStats, setBlockStats] = useState<BlockRunStat[]>(() =>
    buildInitialBlockStats(schedule)
  );
  const [totalJumps, setTotalJumps] = useState(0);
  const [lastAlert, setLastAlert] = useState<AlertBannerState | null>(null);
  const [voicePrompt, setVoicePrompt] = useState<VoicePromptState | null>(null);
  const [completedRun, setCompletedRun] = useState<RunRecord | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  // Refs for accurate drift-free wall-clock calculations
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const onRunCompleteRef = useRef(onRunComplete);
  onRunCompleteRef.current = onRunComplete;

  const statusRef = useRef<RunnerStatus>(status);
  statusRef.current = status;

  const currentIndexRef = useRef<number>(currentIndex);
  currentIndexRef.current = currentIndex;

  const blockStatsRef = useRef<BlockRunStat[]>(blockStats);
  blockStatsRef.current = blockStats;

  const startedAtRef = useRef<number | null>(startedAt);
  startedAtRef.current = startedAt;

  const totalJumpsRef = useRef<number>(totalJumps);
  totalJumpsRef.current = totalJumps;

  const blockEndAtMsRef = useRef<number>(0);
  const lastTickAtMsRef = useRef<number>(0);
  const pauseStartedAtMsRef = useRef<number | null>(null);
  const wakeLockRef = useRef(createWakeLockController());

  // Voice prompt lifecycle refs
  const voiceListenerRef = useRef<VoiceListenerHandle | null>(null);
  const promptCountdownIntervalRef = useRef<number | null>(null);
  const promptSessionTokenRef = useRef<number>(0);

  const cleanupVoicePromptResources = useCallback(() => {
    promptSessionTokenRef.current += 1;
    if (voiceListenerRef.current) {
      voiceListenerRef.current.stop();
      voiceListenerRef.current = null;
    }
    if (promptCountdownIntervalRef.current !== null) {
      window.clearInterval(promptCountdownIntervalRef.current);
      promptCountdownIntervalRef.current = null;
    }
    setVoicePrompt(null);
  }, []);

  // Reset runner whenever active schedule ID changes or edited while idle
  const prevScheduleIdRef = useRef(schedule.id);
  const prevScheduleUpdatedRef = useRef(schedule.updatedAt);

  useEffect(() => {
    const idChanged = prevScheduleIdRef.current !== schedule.id;
    const editedWhileIdle =
      statusRef.current === 'idle' &&
      prevScheduleUpdatedRef.current !== schedule.updatedAt;

    if (idChanged || editedWhileIdle) {
      cleanupVoicePromptResources();
      prevScheduleIdRef.current = schedule.id;
      prevScheduleUpdatedRef.current = schedule.updatedAt;
      const dur = schedule.blocks[0]?.durationSec ?? 60;
      setStatus('idle');
      setCurrentIndex(0);
      setRemainingSec(dur);
      setCurrentBlockPlannedSec(dur);
      setStartedAt(null);
      setBlockStats(buildInitialBlockStats(schedule));
      setTotalJumps(0);
      setCompletedRun(null);
      setLastAlert(null);
      pauseStartedAtMsRef.current = null;
    } else {
      prevScheduleUpdatedRef.current = schedule.updatedAt;
    }
  }, [schedule, cleanupVoicePromptResources]);

  // Manage screen wake lock
  useEffect(() => {
    if ((status === 'running' || status === 'prompting') && settings.keepScreenAwake) {
      wakeLockRef.current.acquire().then((ok) => setWakeLockActive(ok));
    } else {
      wakeLockRef.current.release().then(() => setWakeLockActive(false));
    }
  }, [status, settings.keepScreenAwake]);

  useEffect(() => {
    return () => {
      cleanupVoicePromptResources();
      wakeLockRef.current.release();
    };
  }, [cleanupVoicePromptResources]);

  const finalizeRun = useCallback(
    (statsSnapshot: BlockRunStat[], runStatus: 'completed' | 'ended_early') => {
      const sched = scheduleRef.current;
      const now = Date.now();
      const plannedTotalSec = sched.blocks.reduce((s, b) => s + b.durationSec, 0);
      const actualActiveSec = statsSnapshot.reduce(
        (s, b) => s + Math.round(b.actualElapsedSec),
        0
      );
      const totalPauses = statsSnapshot.reduce((s, b) => s + b.pauseCount, 0);
      const totalPausedSec = statsSnapshot.reduce(
        (s, b) => s + Math.round(b.pausedSec),
        0
      );
      const totalRestarts = statsSnapshot.reduce((s, b) => s + b.restartCount, 0);
      const totalDelays = statsSnapshot.reduce((s, b) => s + (b.delayCount || 0), 0);
      const completedBlocks = statsSnapshot.filter((b) => b.completed).length;

      const record: RunRecord = {
        id: createId('run'),
        scheduleId: sched.id,
        scheduleName: sched.name,
        startedAt: startedAtRef.current || now,
        endedAt: now,
        completedBlocks,
        totalBlocks: sched.blocks.length,
        plannedTotalSec,
        actualActiveSec,
        totalPauses,
        totalPausedSec,
        totalRestarts,
        totalJumps: totalJumpsRef.current,
        totalDelays,
        adherenceScore: computeAdherenceScore(statsSnapshot),
        blockStats: statsSnapshot.map((b) => ({
          ...b,
          actualElapsedSec: Math.round(b.actualElapsedSec),
          pausedSec: Math.round(b.pausedSec),
        })),
        status: runStatus,
      };

      setCompletedRun(record);
      onRunCompleteRef.current(record);
      return record;
    },
    []
  );

  const confirmPromptProceed = useCallback(
    (spokenConfirm?: string) => {
      if (statusRef.current !== 'prompting') return;
      cleanupVoicePromptResources();

      const sched = scheduleRef.current;
      const idx = currentIndexRef.current;
      const currentBlock = sched.blocks[idx];
      const nextIdx = idx + 1;
      const nextBlock = sched.blocks[nextIdx];
      const now = Date.now();

      const updated = blockStatsRef.current.map((s, i) =>
        i === idx ? { ...s, completed: true, skipped: false } : s
      );
      blockStatsRef.current = updated;
      setBlockStats(updated);

      if (!nextBlock) {
        setRemainingSec(0);
        setStatus('completed');
        finalizeRun(updated, 'completed');
        return;
      }

      currentIndexRef.current = nextIdx;
      setCurrentIndex(nextIdx);
      setCurrentBlockPlannedSec(nextBlock.durationSec);
      setRemainingSec(nextBlock.durationSec);

      const confirmText =
        spokenConfirm ||
        `Starting ${nextBlock.label} for ${formatSpokenDuration(nextBlock.durationSec)}.`;

      setLastAlert({
        id: createId('alert'),
        finishedLabel: currentBlock?.label || 'Timer',
        nextLabel: nextBlock.label,
        message: confirmText,
        timestamp: now,
      });

      if (!settingsRef.current.masterMute && currentBlock?.alertMode !== 'silent') {
        speakAnnouncement(confirmText, settingsRef.current);
      }

      if (!currentBlock || currentBlock.autoAdvance) {
        blockEndAtMsRef.current = now + nextBlock.durationSec * 1000;
        lastTickAtMsRef.current = now;
        setStatus('running');
      } else {
        pauseStartedAtMsRef.current = now;
        setStatus('paused');
      }
    },
    [cleanupVoicePromptResources, finalizeRun]
  );

  const confirmPromptDelay = useCallback(
    (customDelaySec?: number, heardPhrase?: string) => {
      if (statusRef.current !== 'prompting') return;
      cleanupVoicePromptResources();
      stopAllSpeech();

      const sched = scheduleRef.current;
      const idx = currentIndexRef.current;
      const currentBlock = sched.blocks[idx];
      if (!currentBlock) return;

      const delaySec = Math.max(
        15,
        customDelaySec ?? settingsRef.current.voicePromptDelaySec ?? 300
      );
      const now = Date.now();

      const updated = blockStatsRef.current.map((s, i) =>
        i === idx
          ? {
              ...s,
              delayCount: (s.delayCount || 0) + 1,
              delayedSec: (s.delayedSec || 0) + delaySec,
              completed: false,
            }
          : s
      );
      blockStatsRef.current = updated;
      setBlockStats(updated);

      const spokenDur = formatSpokenDuration(delaySec);
      const confirmMsg = heardPhrase
        ? `Heard "${heardPhrase}" — delaying next timer and adding ${spokenDur} to ${currentBlock.label}.`
        : `Adding ${spokenDur} to ${currentBlock.label}.`;

      setLastAlert({
        id: createId('alert'),
        finishedLabel: currentBlock.label,
        nextLabel: currentBlock.label,
        message: confirmMsg,
        timestamp: now,
      });

      if (!settingsRef.current.masterMute) {
        speakAnnouncement(
          `No problem. Adding ${spokenDur} to ${currentBlock.label}.`,
          settingsRef.current
        );
      }

      setCurrentBlockPlannedSec(delaySec);
      setRemainingSec(delaySec);
      blockEndAtMsRef.current = now + delaySec * 1000;
      lastTickAtMsRef.current = now;
      setStatus('running');
    },
    [cleanupVoicePromptResources]
  );

  const beginVoicePromptSequence = useCallback(
    (idx: number) => {
      const sched = scheduleRef.current;
      const currentBlock = sched.blocks[idx];
      const nextBlock = sched.blocks[idx + 1];
      if (!currentBlock || !nextBlock) return;

      cleanupVoicePromptResources();
      const token = promptSessionTokenRef.current;
      const delaySec = Math.max(15, settingsRef.current.voicePromptDelaySec || 300);
      const windowSec = Math.max(5, settingsRef.current.voicePromptWindowSec || 10);
      const promptSpeech = buildVoicePromptSpeech(currentBlock, nextBlock, delaySec);

      setRemainingSec(0);
      setStatus('prompting');
      statusRef.current = 'prompting';

      setVoicePrompt({
        finishedIndex: idx,
        finishedLabel: currentBlock.label,
        nextLabel: nextBlock.label,
        delaySec,
        windowSec,
        secondsLeft: windowSec,
        phase: 'speaking',
        micSupported: isVoiceRecognitionSupported(),
        micStatus: 'idle',
        transcript: '',
      });

      const { speechDone } = triggerBlockAlert(
        currentBlock,
        nextBlock,
        settingsRef.current,
        promptSpeech
      );

      // After the prompt speaks, open the 10-second listening + auto-proceed window
      speechDone.then(() => {
        if (promptSessionTokenRef.current !== token || statusRef.current !== 'prompting') {
          return;
        }

        if (!settingsRef.current.masterMute) {
          playPromptReadyTone();
        }

        const deadlineMs = Date.now() + windowSec * 1000;
        setVoicePrompt((prev) =>
          prev ? { ...prev, phase: 'listening', secondsLeft: windowSec } : null
        );

        // Start microphone command listener
        voiceListenerRef.current = startVoiceCommandListener({
          onStatus: (micStatus) => {
            if (promptSessionTokenRef.current !== token) return;
            setVoicePrompt((prev) => (prev ? { ...prev, micStatus } : null));
          },
          onTranscript: (transcript) => {
            if (promptSessionTokenRef.current !== token) return;
            setVoicePrompt((prev) => (prev ? { ...prev, transcript } : null));
          },
          onCommand: (intent, heardText) => {
            if (promptSessionTokenRef.current !== token) return;
            if (intent === 'delay') {
              confirmPromptDelay(delaySec, heardText);
            } else {
              confirmPromptProceed(
                `Heard "${heardText}" — starting ${nextBlock.label} for ${formatSpokenDuration(
                  nextBlock.durationSec
                )}.`
              );
            }
          },
        });

        // 10-second auto-advance countdown
        promptCountdownIntervalRef.current = window.setInterval(() => {
          if (promptSessionTokenRef.current !== token) return;
          const secsLeft = Math.max(0, (deadlineMs - Date.now()) / 1000);
          if (secsLeft <= 0) {
            confirmPromptProceed(
              `No delay requested — auto-starting ${nextBlock.label} for ${formatSpokenDuration(
                nextBlock.durationSec
              )}.`
            );
          } else {
            setVoicePrompt((prev) =>
              prev ? { ...prev, secondsLeft: secsLeft } : null
            );
          }
        }, 120);
      });
    },
    [cleanupVoicePromptResources, confirmPromptDelay, confirmPromptProceed]
  );

  // Main accurate timer loop
  useEffect(() => {
    if (status !== 'running') return;

    const interval = window.setInterval(() => {
      const now = Date.now();
      const dtSec = Math.max(0, (now - lastTickAtMsRef.current) / 1000);
      lastTickAtMsRef.current = now;

      const idx = currentIndexRef.current;
      const sched = scheduleRef.current;
      const currentBlock = sched.blocks[idx];
      if (!currentBlock) return;

      const remMs = blockEndAtMsRef.current - now;

      const updatedStats = blockStatsRef.current.map((s, i) =>
        i === idx ? { ...s, actualElapsedSec: s.actualElapsedSec + dtSec } : s
      );

      if (remMs <= 0) {
        const nextIdx = idx + 1;
        const nextBlock = sched.blocks[nextIdx] || null;
        const shouldVoicePrompt =
          !!nextBlock &&
          (currentBlock.voicePromptOverride === 'on' ||
            (currentBlock.voicePromptOverride !== 'off' &&
              settingsRef.current.voicePromptEnabled));

        if (shouldVoicePrompt) {
          blockStatsRef.current = updatedStats;
          setBlockStats(updatedStats);
          beginVoicePromptSequence(idx);
          return;
        }

        // Standard immediate auto-advance transition
        updatedStats[idx] = {
          ...updatedStats[idx],
          completed: true,
          skipped: false,
        };
        blockStatsRef.current = updatedStats;
        setBlockStats(updatedStats);

        const { message } = triggerBlockAlert(
          currentBlock,
          nextBlock,
          settingsRef.current
        );

        setLastAlert({
          id: createId('alert'),
          finishedLabel: currentBlock.label,
          nextLabel: nextBlock ? nextBlock.label : null,
          message,
          timestamp: now,
        });

        if (nextBlock) {
          currentIndexRef.current = nextIdx;
          setCurrentIndex(nextIdx);
          setCurrentBlockPlannedSec(nextBlock.durationSec);
          setRemainingSec(nextBlock.durationSec);

          if (currentBlock.autoAdvance) {
            blockEndAtMsRef.current = now + nextBlock.durationSec * 1000;
            lastTickAtMsRef.current = now;
          } else {
            setStatus('paused');
            pauseStartedAtMsRef.current = now;
          }
        } else {
          setRemainingSec(0);
          setStatus('completed');
          finalizeRun(updatedStats, 'completed');
        }
      } else {
        blockStatsRef.current = updatedStats;
        setBlockStats(updatedStats);
        setRemainingSec(remMs / 1000);
      }
    }, 200);

    return () => window.clearInterval(interval);
  }, [status, finalizeRun, beginVoicePromptSequence]);

  const commitPendingPauseTime = useCallback(() => {
    if (pauseStartedAtMsRef.current !== null) {
      const pausedDeltaSec = (Date.now() - pauseStartedAtMsRef.current) / 1000;
      pauseStartedAtMsRef.current = null;
      const idx = currentIndexRef.current;
      const updated = blockStatsRef.current.map((s, i) =>
        i === idx ? { ...s, pausedSec: s.pausedSec + pausedDeltaSec } : s
      );
      blockStatsRef.current = updated;
      setBlockStats(updated);
    }
  }, []);

  const start = useCallback(() => {
    const sched = scheduleRef.current;
    if (sched.blocks.length === 0) return;
    unlockAudioEngine();

    if (statusRef.current === 'prompting') {
      confirmPromptProceed();
      return;
    }

    const now = Date.now();
    if (statusRef.current === 'idle' || statusRef.current === 'completed') {
      cleanupVoicePromptResources();
      const initialStats = buildInitialBlockStats(sched);
      const firstDur = sched.blocks[0].durationSec;
      blockStatsRef.current = initialStats;
      setBlockStats(initialStats);
      currentIndexRef.current = 0;
      setCurrentIndex(0);
      setCurrentBlockPlannedSec(firstDur);
      setRemainingSec(firstDur);
      setStartedAt(now);
      setTotalJumps(0);
      setCompletedRun(null);
      setLastAlert(null);
      blockEndAtMsRef.current = now + firstDur * 1000;
      lastTickAtMsRef.current = now;
      pauseStartedAtMsRef.current = null;
      setStatus('running');
    } else if (statusRef.current === 'paused') {
      commitPendingPauseTime();
      blockEndAtMsRef.current = now + remainingSec * 1000;
      lastTickAtMsRef.current = now;
      setStatus('running');
    }
  }, [
    cleanupVoicePromptResources,
    commitPendingPauseTime,
    confirmPromptProceed,
    remainingSec,
  ]);

  const pause = useCallback(() => {
    if (statusRef.current !== 'running') return;
    const now = Date.now();
    const remSec = Math.max(0, (blockEndAtMsRef.current - now) / 1000);
    setRemainingSec(remSec);
    pauseStartedAtMsRef.current = now;

    const idx = currentIndexRef.current;
    const updated = blockStatsRef.current.map((s, i) =>
      i === idx ? { ...s, pauseCount: s.pauseCount + 1 } : s
    );
    blockStatsRef.current = updated;
    setBlockStats(updated);
    setStatus('paused');
  }, []);

  const togglePlayPause = useCallback(() => {
    if (statusRef.current === 'running') {
      pause();
    } else {
      start();
    }
  }, [pause, start]);

  const restartCurrentBlock = useCallback(() => {
    const sched = scheduleRef.current;
    const idx = currentIndexRef.current;
    const block = sched.blocks[idx];
    if (!block) return;
    unlockAudioEngine();
    cleanupVoicePromptResources();
    commitPendingPauseTime();

    const now = Date.now();
    if (!startedAtRef.current) setStartedAt(now);

    const updated = blockStatsRef.current.map((s, i) =>
      i === idx ? { ...s, restartCount: s.restartCount + 1, completed: false } : s
    );
    blockStatsRef.current = updated;
    setBlockStats(updated);

    setCurrentBlockPlannedSec(block.durationSec);
    setRemainingSec(block.durationSec);
    blockEndAtMsRef.current = now + block.durationSec * 1000;
    lastTickAtMsRef.current = now;
    setCompletedRun(null);
    setStatus('running');
  }, [cleanupVoicePromptResources, commitPendingPauseTime]);

  const restartSchedule = useCallback(() => {
    const sched = scheduleRef.current;
    if (sched.blocks.length === 0) return;
    unlockAudioEngine();
    cleanupVoicePromptResources();
    pauseStartedAtMsRef.current = null;
    const now = Date.now();
    const firstDur = sched.blocks[0].durationSec;
    const initialStats = buildInitialBlockStats(sched);
    blockStatsRef.current = initialStats;
    setBlockStats(initialStats);
    currentIndexRef.current = 0;
    setCurrentIndex(0);
    setCurrentBlockPlannedSec(firstDur);
    setRemainingSec(firstDur);
    setStartedAt(now);
    setTotalJumps(0);
    setCompletedRun(null);
    setLastAlert(null);
    blockEndAtMsRef.current = now + firstDur * 1000;
    lastTickAtMsRef.current = now;
    setStatus('running');
  }, [cleanupVoicePromptResources]);

  const jumpToBlock = useCallback(
    (targetIndex: number, autoStart = true) => {
      const sched = scheduleRef.current;
      if (targetIndex < 0 || targetIndex >= sched.blocks.length) return;
      unlockAudioEngine();
      cleanupVoicePromptResources();
      commitPendingPauseTime();

      const now = Date.now();
      const prevIdx = currentIndexRef.current;
      const targetBlock = sched.blocks[targetIndex];

      let stats =
        statusRef.current === 'idle' || statusRef.current === 'completed'
          ? buildInitialBlockStats(sched)
          : [...blockStatsRef.current];

      if (!startedAtRef.current || statusRef.current === 'completed') {
        setStartedAt(now);
      }

      if (
        statusRef.current === 'running' ||
        statusRef.current === 'paused' ||
        statusRef.current === 'prompting'
      ) {
        if (targetIndex > prevIdx) {
          stats = stats.map((s, i) => {
            if (i >= prevIdx && i < targetIndex && !s.completed) {
              return { ...s, skipped: true };
            }
            return s;
          });
        }
        setTotalJumps((j) => j + 1);
      }

      stats = stats.map((s, i) =>
        i === targetIndex
          ? {
              ...s,
              jumpedIntoCount: s.jumpedIntoCount + 1,
              completed: false,
              skipped: false,
            }
          : s
      );

      blockStatsRef.current = stats;
      setBlockStats(stats);
      currentIndexRef.current = targetIndex;
      setCurrentIndex(targetIndex);
      setCurrentBlockPlannedSec(targetBlock.durationSec);
      setRemainingSec(targetBlock.durationSec);
      setCompletedRun(null);

      if (autoStart) {
        blockEndAtMsRef.current = now + targetBlock.durationSec * 1000;
        lastTickAtMsRef.current = now;
        setStatus('running');
      } else {
        pauseStartedAtMsRef.current = now;
        setStatus('paused');
      }
    },
    [cleanupVoicePromptResources, commitPendingPauseTime]
  );

  const skipNext = useCallback(() => {
    const next = currentIndexRef.current + 1;
    if (next < scheduleRef.current.blocks.length) {
      jumpToBlock(next, true);
    }
  }, [jumpToBlock]);

  const skipPrev = useCallback(() => {
    const prev = Math.max(0, currentIndexRef.current - 1);
    jumpToBlock(prev, true);
  }, [jumpToBlock]);

  const adjustTime = useCallback((deltaSec: number) => {
    const now = Date.now();
    if (statusRef.current === 'running') {
      const nextRemMs = Math.max(5000, blockEndAtMsRef.current - now + deltaSec * 1000);
      blockEndAtMsRef.current = now + nextRemMs;
      setRemainingSec(nextRemMs / 1000);
    } else {
      setRemainingSec((r) => Math.max(5, r + deltaSec));
    }
    setCurrentBlockPlannedSec((p) => Math.max(5, p + deltaSec));
  }, []);

  const finishEarly = useCallback(() => {
    if (statusRef.current === 'idle') return;
    cleanupVoicePromptResources();
    commitPendingPauseTime();
    setStatus('completed');
    finalizeRun(blockStatsRef.current, 'ended_early');
  }, [cleanupVoicePromptResources, commitPendingPauseTime, finalizeRun]);

  const dismissAlert = useCallback(() => setLastAlert(null), []);

  const totalPauses = blockStats.reduce((s, b) => s + b.pauseCount, 0);
  const totalPausedSec = Math.round(
    blockStats.reduce((s, b) => s + b.pausedSec, 0)
  );
  const totalRestarts = blockStats.reduce((s, b) => s + b.restartCount, 0);
  const totalDelays = blockStats.reduce((s, b) => s + (b.delayCount || 0), 0);

  return {
    state: {
      status,
      currentIndex,
      remainingSec,
      currentBlockPlannedSec,
      startedAt,
      totalPauses,
      totalPausedSec,
      totalRestarts,
      totalJumps,
      totalDelays,
      blockStats,
      lastAlert,
      voicePrompt,
      completedRun,
      wakeLockActive,
    } as RunnerState,
    actions: {
      start,
      pause,
      togglePlayPause,
      restartCurrentBlock,
      restartSchedule,
      jumpToBlock,
      skipNext,
      skipPrev,
      adjustTime,
      finishEarly,
      dismissAlert,
      confirmPromptProceed,
      confirmPromptDelay,
    },
  };
}
