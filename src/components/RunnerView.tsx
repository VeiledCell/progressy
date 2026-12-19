import React from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  ChevronRight,
  Clock,
  Edit3,
  FastForward,
  Flag,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Share2,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  TimerReset,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { CATEGORY_LABELS, COLOR_PALETTE, RINGTONE_LABELS } from '../data/presets';
import { RunnerState } from '../hooks/useScheduleRunner';
import { AppSettings, NavTab, Schedule } from '../types';
import {
  formatClock,
  formatHumanDuration,
  formatTimeOfDay,
  getScheduleTotalSeconds,
} from '../utils/format';

interface RunnerViewProps {
  schedules: Schedule[];
  activeSchedule: Schedule;
  runnerState: RunnerState;
  settings: AppSettings;
  onSelectSchedule: (id: string) => void;
  onEditSchedule: (schedule: Schedule) => void;
  onOpenQuickCapture: () => void;
  onToggleMute: () => void;
  onToggleVoicePrompt: () => void;
  onOpenSettings: () => void;
  onNavigate: (tab: NavTab) => void;
  onShareLatestRun: () => void;
  actions: {
    start: () => void;
    pause: () => void;
    togglePlayPause: () => void;
    restartCurrentBlock: () => void;
    restartSchedule: () => void;
    jumpToBlock: (index: number, autoStart?: boolean) => void;
    skipNext: () => void;
    skipPrev: () => void;
    adjustTime: (deltaSec: number) => void;
    finishEarly: () => void;
    dismissAlert: () => void;
    confirmPromptProceed: (spokenConfirm?: string) => void;
    confirmPromptDelay: (customDelaySec?: number, heardPhrase?: string) => void;
  };
}

export const RunnerView: React.FC<RunnerViewProps> = ({
  schedules,
  activeSchedule,
  runnerState,
  settings,
  onSelectSchedule,
  onEditSchedule,
  onOpenQuickCapture,
  onToggleMute,
  onToggleVoicePrompt,
  onOpenSettings,
  onNavigate,
  onShareLatestRun,
  actions,
}) => {
  const {
    status,
    currentIndex,
    remainingSec,
    currentBlockPlannedSec,
    totalPauses,
    totalPausedSec,
    totalDelays,
    totalJumps,
    blockStats,
    lastAlert,
    voicePrompt,
    completedRun,
    wakeLockActive,
  } = runnerState;

  const currentBlock = activeSchedule.blocks[currentIndex] || activeSchedule.blocks[0];
  const nextBlock = activeSchedule.blocks[currentIndex + 1] || null;
  const palette = currentBlock
    ? COLOR_PALETTE[currentBlock.color] || COLOR_PALETTE.indigo
    : COLOR_PALETTE.indigo;

  const totalScheduleSec = getScheduleTotalSeconds(activeSchedule.blocks);
  const futureBlocksSec = activeSchedule.blocks
    .slice(currentIndex + 1)
    .reduce((sum, b) => sum + b.durationSec, 0);
  const totalRemainingSec =
    status === 'completed' ? 0 : Math.max(0, remainingSec) + futureBlocksSec;
  const overallProgress =
    totalScheduleSec > 0
      ? Math.min(
          100,
          Math.max(0, ((totalScheduleSec - totalRemainingSec) / totalScheduleSec) * 100)
        )
      : 0;

  const blockProgress =
    currentBlockPlannedSec > 0
      ? Math.min(
          100,
          Math.max(0, ((currentBlockPlannedSec - remainingSec) / currentBlockPlannedSec) * 100)
        )
      : 0;

  const radius = 114;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - blockProgress / 100);

  const estimatedFinishMs = Date.now() + totalRemainingSec * 1000;
  const delayLabel = formatHumanDuration(settings.voicePromptDelaySec);

  return (
    <div className="runner-layout">
      {/* Top Schedule Switcher Bar */}
      <div className="runner-toolbar card">
        <div className="toolbar-left">
          <label className="field-micro-label" htmlFor="schedule-picker">
            ACTIVE SCHEDULE
          </label>
          <div className="schedule-picker-row">
            <select
              id="schedule-picker"
              className="select-input"
              value={activeSchedule.id}
              onChange={(e) => onSelectSchedule(e.target.value)}
            >
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({formatHumanDuration(getScheduleTotalSeconds(s.blocks))})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onEditSchedule(activeSchedule)}
              title="Edit this schedule"
            >
              <Edit3 size={15} />
              <span>Edit</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onOpenQuickCapture}
              title="Speak or type tasks and time frames to build a schedule instantly"
            >
              <Sparkles size={14} />
              <span>Quick Capture</span>
            </button>
          </div>
        </div>

        <div className="toolbar-right">
          <button
            type="button"
            className={`pill-toggle ${
              settings.voicePromptEnabled ? 'is-prompt-on' : ''
            }`}
            onClick={onToggleVoicePrompt}
            title={`Voice prompt on ring: say "OK" (or wait ${settings.voicePromptWindowSec}s) to continue, or "Hold on" / "Not yet" to delay by ${delayLabel}`}
          >
            {settings.voicePromptEnabled ? <Mic size={14} /> : <MicOff size={14} />}
            <span>
              {settings.voicePromptEnabled
                ? `Voice Prompt (+${delayLabel})`
                : 'Voice Prompt Off'}
            </span>
          </button>

          <button
            type="button"
            className={`pill-toggle ${settings.masterMute ? 'is-muted' : 'is-active'}`}
            onClick={onToggleMute}
            title={settings.masterMute ? 'Unmute alerts' : 'Mute alerts'}
          >
            {settings.masterMute ? <VolumeX size={15} /> : <Volume2 size={15} />}
            <span>{settings.masterMute ? 'Muted' : 'Natural Voice On'}</span>
          </button>

          {wakeLockActive && (
            <span className="pill-badge" title="Screen will stay awake while running">
              <Zap size={13} /> Awake
            </span>
          )}
        </div>
      </div>

      {/* Transition Alert Banner */}
      {lastAlert && status !== 'prompting' && (
        <div className="alert-banner" role="status" aria-live="polite">
          <div className="alert-banner-icon">
            <Bell size={18} />
          </div>
          <div className="alert-banner-body">
            <div className="alert-banner-title">
              {lastAlert.nextLabel === lastAlert.finishedLabel
                ? `Delayed — Extended "${lastAlert.finishedLabel}"`
                : lastAlert.nextLabel
                  ? `Completed "${lastAlert.finishedLabel}" → Started "${lastAlert.nextLabel}"`
                  : `Schedule Complete: "${lastAlert.finishedLabel}"`}
            </div>
            <div className="alert-banner-msg">{lastAlert.message}</div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={actions.dismissAlert}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Grid */}
      <div className="runner-grid">
        {/* Left: Active Timer Stage */}
        <section className="timer-stage card">
          <div className="overall-progress-header">
            <div className="overall-meta">
              <span className="mono-badge">
                Block {Math.min(currentIndex + 1, activeSchedule.blocks.length)} /{' '}
                {activeSchedule.blocks.length}
              </span>
              <span className="meta-muted">
                Total left: <strong>{formatClock(totalRemainingSec)}</strong>
              </span>
            </div>
            <div className="meta-muted finish-eta">
              <Clock size={13} />
              <span>
                {status === 'completed'
                  ? 'Finished'
                  : `Est. finish ${formatTimeOfDay(estimatedFinishMs)}`}
              </span>
            </div>
          </div>

          <div className="overall-bar-track" aria-label="Overall schedule progress">
            <div
              className="overall-bar-fill"
              style={{
                width: `${overallProgress}%`,
                background: `linear-gradient(90deg, ${palette.hex}, #06b6d4)`,
              }}
            />
          </div>

          {/* VOICE PROMPTING INTERACTIVE PANEL */}
          {status === 'prompting' && voicePrompt ? (
            <div className="voice-prompt-panel" role="alert" aria-live="assertive">
              <div
                className={`mic-pulse-ring ${
                  voicePrompt.phase === 'listening' &&
                  voicePrompt.micStatus === 'listening'
                    ? 'is-listening'
                    : ''
                }`}
              >
                <Mic size={34} />
              </div>

              <span className="active-pill">
                {voicePrompt.phase === 'speaking'
                  ? 'Speaking Prompt…'
                  : voicePrompt.micStatus === 'listening'
                    ? 'Listening for Voice Command'
                    : voicePrompt.micStatus === 'denied'
                      ? 'Mic Blocked — Use Buttons or Wait'
                      : 'Voice Prompt Window'}
              </span>

              <h2>“{voicePrompt.finishedLabel}” is complete</h2>
              <p className="muted-text">
                Say <strong>“OK”</strong> (or stay quiet) to start{' '}
                <strong>{voicePrompt.nextLabel}</strong>, or say{' '}
                <strong>“Not yet”</strong> / <strong>“Hold on”</strong> to delay by{' '}
                <strong>{formatHumanDuration(voicePrompt.delaySec)}</strong>.
              </p>

              {/* 10s Auto-Proceed Bar */}
              <div className="prompt-countdown-box">
                <div className="prompt-countdown-top">
                  <span>Auto-starting “{voicePrompt.nextLabel}”</span>
                  <strong className="mono-countdown">
                    {voicePrompt.phase === 'speaking'
                      ? `${voicePrompt.windowSec}s`
                      : `${Math.ceil(voicePrompt.secondsLeft)}s`}
                  </strong>
                </div>
                <div className="prompt-bar-track">
                  <div
                    className="prompt-bar-fill"
                    style={{
                      width: `${
                        voicePrompt.phase === 'speaking'
                          ? 100
                          : Math.max(
                              0,
                              (voicePrompt.secondsLeft /
                                Math.max(1, voicePrompt.windowSec)) *
                                100
                            )
                      }%`,
                    }}
                  />
                </div>
              </div>

              {voicePrompt.transcript && (
                <div className="transcript-pill">
                  Heard: <strong>“{voicePrompt.transcript}”</strong>
                </div>
              )}

              <div className="prompt-action-buttons">
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => actions.confirmPromptProceed()}
                >
                  <Play size={17} />
                  <span>OK — Start Next Now</span>
                </button>
                <button
                  type="button"
                  className="btn btn-amber btn-lg"
                  onClick={() => actions.confirmPromptDelay(voicePrompt.delaySec)}
                >
                  <TimerReset size={17} />
                  <span>
                    Hold On — Delay +{formatHumanDuration(voicePrompt.delaySec)}
                  </span>
                </button>
              </div>
            </div>
          ) : status === 'completed' && completedRun ? (
            <div className="completed-panel">
              <div className="completed-icon">
                <CheckCircle2 size={44} />
              </div>
              <h2>Schedule Complete!</h2>
              <p className="muted-text">
                You completed {completedRun.completedBlocks} of {completedRun.totalBlocks}{' '}
                blocks in <strong>{formatHumanDuration(completedRun.actualActiveSec)}</strong>.
              </p>

              <div className="completed-stats-grid">
                <div className="mini-stat">
                  <span className="mini-stat-label">Adherence</span>
                  <span className="mini-stat-val accent-emerald">
                    {completedRun.adherenceScore}%
                  </span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-label">Pauses</span>
                  <span className="mini-stat-val">{completedRun.totalPauses}</span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-label">Delays</span>
                  <span className="mini-stat-val">
                    {completedRun.totalDelays || 0}
                  </span>
                </div>
              </div>

              <div className="completed-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onShareLatestRun}
                >
                  <Share2 size={16} />
                  <span>Share Progress</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onNavigate('analytics')}
                >
                  <Sparkles size={16} />
                  <span>Insights & Recommendations</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={actions.restartSchedule}
                >
                  <RotateCcw size={16} />
                  <span>Run Again</span>
                </button>
              </div>
            </div>
          ) : (
            currentBlock && (
              <>
                <div className="dial-wrapper">
                  <svg className="timer-dial" viewBox="0 0 264 264" aria-hidden="true">
                    <circle
                      cx="132"
                      cy="132"
                      r={radius}
                      className="dial-track"
                      strokeWidth="12"
                      fill="none"
                    />
                    <circle
                      cx="132"
                      cy="132"
                      r={radius}
                      className="dial-progress"
                      stroke={palette.hex}
                      strokeWidth="12"
                      strokeLinecap="round"
                      fill="none"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                      transform="rotate(-90 132 132)"
                    />
                  </svg>

                  <div className="dial-center">
                    <span
                      className="category-chip"
                      style={{
                        backgroundColor: palette.soft,
                        color: palette.hex,
                        borderColor: palette.border,
                      }}
                    >
                      {CATEGORY_LABELS[currentBlock.category] || currentBlock.category}
                    </span>

                    <div className="dial-time" aria-live="off">
                      {formatClock(remainingSec)}
                    </div>

                    <div className="dial-status-pill">
                      <span
                        className={`status-dot ${
                          status === 'running'
                            ? 'dot-running'
                            : status === 'paused'
                              ? 'dot-paused'
                              : 'dot-idle'
                        }`}
                      />
                      <span>
                        {status === 'running'
                          ? 'Running'
                          : status === 'paused'
                            ? 'Paused'
                            : 'Ready to Start'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="active-block-info">
                  <h2 className="active-block-title">{currentBlock.label}</h2>
                  {currentBlock.notes && (
                    <p className="active-block-notes">{currentBlock.notes}</p>
                  )}
                  <div className="alert-meta-chips">
                    <button
                      type="button"
                      className="meta-chip clickable-chip"
                      onClick={onOpenSettings}
                      title="Change natural voice or ringtone settings"
                    >
                      {currentBlock.alertMode === 'silent' ? (
                        <BellOff size={12} />
                      ) : (
                        <Bell size={12} />
                      )}
                      {currentBlock.alertMode === 'both'
                        ? `Voice + ${RINGTONE_LABELS[currentBlock.ringtone]}`
                        : currentBlock.alertMode === 'tts'
                          ? 'Natural Voice (TTS)'
                          : currentBlock.alertMode === 'ringtone'
                            ? RINGTONE_LABELS[currentBlock.ringtone]
                            : 'Silent Alert'}
                    </button>
                    <span className="meta-chip">
                      {settings.voicePromptEnabled &&
                      currentBlock.voicePromptOverride !== 'off' ? (
                        <>
                          <Mic size={12} />
                          Prompt: “OK” / “Hold on” (+{delayLabel})
                        </>
                      ) : (
                        <>
                          <FastForward size={12} />
                          {currentBlock.autoAdvance
                            ? 'Auto-starts next'
                            : 'Pauses after block'}
                        </>
                      )}
                    </span>
                  </div>
                </div>

                {/* Playback Controls */}
                <div className="controls-primary">
                  <button
                    type="button"
                    className="btn btn-icon-round"
                    onClick={actions.skipPrev}
                    disabled={currentIndex === 0}
                    title="Previous timer block"
                    aria-label="Previous timer block"
                  >
                    <SkipBack size={20} />
                  </button>

                  <button
                    type="button"
                    className="btn btn-play-main"
                    style={{ backgroundColor: palette.hex }}
                    onClick={actions.togglePlayPause}
                  >
                    {status === 'running' ? (
                      <>
                        <Pause size={22} />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play size={22} />
                        <span>{status === 'paused' ? 'Resume' : 'Start Schedule'}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    className="btn btn-icon-round"
                    onClick={actions.skipNext}
                    disabled={currentIndex >= activeSchedule.blocks.length - 1}
                    title="Jump to next timer block"
                    aria-label="Next timer block"
                  >
                    <SkipForward size={20} />
                  </button>
                </div>

                <div className="controls-secondary">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={actions.restartCurrentBlock}
                    title="Restart current block from its full duration"
                  >
                    <RotateCcw size={14} />
                    <span>Restart Block</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={actions.restartSchedule}
                    title="Restart entire schedule from block 1"
                  >
                    <Flag size={14} />
                    <span>Restart All</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => actions.adjustTime(60)}
                    title="Add 1 minute to current timer"
                  >
                    <Plus size={14} />
                    <span>1m</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => actions.adjustTime(300)}
                    title="Add 5 minutes to current timer"
                  >
                    <Plus size={14} />
                    <span>5m</span>
                  </button>

                  {(status === 'running' || status === 'paused') && (
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-sm"
                      onClick={actions.finishEarly}
                      title="End now and log progress to stats"
                    >
                      <Square size={13} />
                      <span>End & Log</span>
                    </button>
                  )}
                </div>

                {/* Up Next Preview */}
                <div className="up-next-box">
                  <span className="up-next-label">UP NEXT</span>
                  {nextBlock ? (
                    <button
                      type="button"
                      className="up-next-content"
                      onClick={() => actions.jumpToBlock(currentIndex + 1, true)}
                      title="Click to jump to this block now"
                    >
                      <span
                        className="color-dot"
                        style={{
                          backgroundColor:
                            COLOR_PALETTE[nextBlock.color]?.hex || '#6366f1',
                        }}
                      />
                      <span className="up-next-name">{nextBlock.label}</span>
                      <span className="up-next-dur">
                        {formatHumanDuration(nextBlock.durationSec)}
                      </span>
                      <ChevronRight size={15} className="muted-icon" />
                    </button>
                  ) : (
                    <span className="up-next-final">
                      Final block — completion alert & summary will play next
                    </span>
                  )}
                </div>
              </>
            )
          )}

          {/* Live Session Telemetry Strip */}
          <div className="live-telemetry-strip">
            <div className="telemetry-item">
              <span className="telemetry-val">{totalPauses}</span>
              <span className="telemetry-lbl">Pauses</span>
            </div>
            <div className="telemetry-item">
              <span className="telemetry-val">{formatHumanDuration(totalPausedSec)}</span>
              <span className="telemetry-lbl">Paused Time</span>
            </div>
            <div className="telemetry-item">
              <span className="telemetry-val">{totalDelays}</span>
              <span className="telemetry-lbl">Delays</span>
            </div>
            <div className="telemetry-item">
              <span className="telemetry-val">{totalJumps}</span>
              <span className="telemetry-lbl">Jumps</span>
            </div>
          </div>
        </section>

        {/* Right: Interactive Schedule Timeline & Jump List */}
        <aside className="queue-panel card">
          <div className="queue-header">
            <div>
              <h3>Schedule Sequence</h3>
              <p className="queue-subtitle">
                Tap any block to jump and restart from that point
              </p>
            </div>
            <span className="duration-pill">
              {formatHumanDuration(totalScheduleSec)}
            </span>
          </div>

          <div className="proportional-bar" role="list" aria-label="Schedule timeline proportions">
            {activeSchedule.blocks.map((block, idx) => {
              const pct = Math.max(
                4,
                (block.durationSec / Math.max(1, totalScheduleSec)) * 100
              );
              const color = COLOR_PALETTE[block.color]?.hex || '#6366f1';
              const isCurrent = idx === currentIndex && status !== 'completed';
              const isDone = blockStats[idx]?.completed;
              return (
                <button
                  key={block.id}
                  type="button"
                  className={`prop-seg ${isCurrent ? 'is-current' : ''} ${
                    isDone ? 'is-done' : ''
                  }`}
                  style={{ width: `${pct}%`, backgroundColor: color }}
                  title={`Jump to ${block.label} (${formatHumanDuration(block.durationSec)})`}
                  onClick={() => actions.jumpToBlock(idx, true)}
                />
              );
            })}
          </div>

          <div className="queue-list">
            {activeSchedule.blocks.map((block, idx) => {
              const bColor = COLOR_PALETTE[block.color] || COLOR_PALETTE.indigo;
              const stat = blockStats[idx];
              const isCurrent = idx === currentIndex && status !== 'completed';
              const isDone = stat?.completed;
              const isSkipped = stat?.skipped && !isDone;

              return (
                <button
                  key={block.id}
                  type="button"
                  className={`queue-item ${isCurrent ? 'is-current' : ''} ${
                    isDone ? 'is-done' : ''
                  }`}
                  onClick={() => actions.jumpToBlock(idx, true)}
                >
                  <div
                    className="queue-index"
                    style={{
                      backgroundColor: isCurrent
                        ? bColor.hex
                        : isDone
                          ? 'rgba(16, 185, 129, 0.2)'
                          : bColor.soft,
                      color: isCurrent
                        ? '#ffffff'
                        : isDone
                          ? '#10b981'
                          : bColor.hex,
                    }}
                  >
                    {isDone ? <CheckCircle2 size={15} /> : idx + 1}
                  </div>

                  <div className="queue-item-body">
                    <div className="queue-item-top">
                      <span className="queue-item-label">{block.label}</span>
                      <span className="queue-item-dur">
                        {formatHumanDuration(block.durationSec)}
                      </span>
                    </div>
                    <div className="queue-item-meta">
                      <span>{CATEGORY_LABELS[block.category]}</span>
                      <span>•</span>
                      <span>
                        {block.alertMode === 'both'
                          ? 'Voice + Chime'
                          : block.alertMode === 'tts'
                            ? 'Voice'
                            : block.alertMode === 'ringtone'
                              ? RINGTONE_LABELS[block.ringtone]
                              : 'Silent'}
                      </span>
                      {stat && stat.pauseCount > 0 && (
                        <span className="queue-stat-tag">
                          {stat.pauseCount} pause{stat.pauseCount > 1 ? 's' : ''}
                        </span>
                      )}
                      {stat && (stat.delayCount || 0) > 0 && (
                        <span className="queue-stat-tag delay">
                          +{formatHumanDuration(stat.delayedSec || 0)}
                        </span>
                      )}
                      {isSkipped && <span className="queue-stat-tag muted">Skipped</span>}
                    </div>
                  </div>

                  <div className="queue-jump-hint">
                    {isCurrent ? (
                      <span className="live-tag">
                        {status === 'prompting' ? 'PROMPT' : 'ACTIVE'}
                      </span>
                    ) : (
                      <Play size={14} />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
};
