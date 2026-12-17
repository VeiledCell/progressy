import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Lock,
  PauseCircle,
  Share2,
  Sparkles,
  Trash2,
  TrendingUp,
  Wand2,
} from 'lucide-react';
import { COLOR_PALETTE } from '../data/presets';
import { Recommendation, RunRecord, Schedule } from '../types';
import {
  computeBlockFriction,
  computeOverallAnalytics,
  generateRecommendations,
} from '../utils/analytics';
import { GUEST_LIMITS } from '../utils/auth';
import { formatHumanDuration, formatShortDate } from '../utils/format';

interface AnalyticsViewProps {
  schedules: Schedule[];
  runs: RunRecord[];
  isGuest: boolean;
  onRequireLogin: (reason: string) => void;
  onApplyRecommendation: (rec: Recommendation) => void;
  onShareRun: (run: RunRecord) => void;
  onClearRuns: () => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  schedules,
  runs,
  isGuest,
  onRequireLogin,
  onApplyRecommendation,
  onShareRun,
  onClearRuns,
}) => {
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>('all');
  const [expandedRunId, setExpandedRunId] = useState<string | null>(
    runs[0]?.id ?? null
  );
  const [appliedRecIds, setAppliedRecIds] = useState<Record<string, boolean>>({});

  const filteredRuns = useMemo(() => {
    if (selectedScheduleId === 'all') return runs;
    return runs.filter((r) => r.scheduleId === selectedScheduleId);
  }, [runs, selectedScheduleId]);

  const stats = useMemo(() => computeOverallAnalytics(filteredRuns), [filteredRuns]);

  const recommendations = useMemo(
    () =>
      generateRecommendations(
        schedules,
        runs,
        selectedScheduleId === 'all' ? undefined : selectedScheduleId
      ),
    [schedules, runs, selectedScheduleId]
  );

  // Pick schedule for per-block friction chart
  const frictionSchedule = useMemo(() => {
    if (selectedScheduleId !== 'all') {
      return schedules.find((s) => s.id === selectedScheduleId) || schedules[0];
    }
    // Prefer most-recently run schedule
    const recentSchedId = runs[0]?.scheduleId;
    return schedules.find((s) => s.id === recentSchedId) || schedules[0];
  }, [schedules, runs, selectedScheduleId]);

  const blockFriction = useMemo(() => {
    if (!frictionSchedule) return [];
    return computeBlockFriction(frictionSchedule, runs);
  }, [frictionSchedule, runs]);

  const chartRuns = useMemo(() => {
    return [...filteredRuns].slice(0, 10).reverse();
  }, [filteredRuns]);

  const maxPausesInChart = Math.max(
    3,
    ...chartRuns.map((r) => r.totalPauses)
  );

  const handleApply = (rec: Recommendation) => {
    onApplyRecommendation(rec);
    setAppliedRecIds((prev) => ({ ...prev, [rec.id]: true }));
  };

  return (
    <div className="analytics-view">
      {/* Header & Filter */}
      <div className="section-header-row">
        <div>
          <h2>Analytics & Next-Run Coaching</h2>
          <p className="muted-text">
            Track pause patterns, focus adherence, and apply data-driven tweaks to your schedules.
          </p>
        </div>

        <div className="analytics-filter-row">
          <select
            className="select-input"
            value={selectedScheduleId}
            onChange={(e) => setSelectedScheduleId(e.target.value)}
            aria-label="Filter analytics by schedule"
          >
            <option value="all">All Schedules ({runs.length} runs)</option>
            {schedules.map((s) => {
              const count = runs.filter((r) => r.scheduleId === s.id).length;
              return (
                <option key={s.id} value={s.id}>
                  {s.name} ({count} {count === 1 ? 'run' : 'runs'})
                </option>
              );
            })}
          </select>

          {runs.length > 0 && (
            <button
              type="button"
              className="btn btn-danger-ghost btn-sm"
              onClick={onClearRuns}
              title="Clear all run history"
            >
              <Trash2 size={14} />
              <span>Reset Stats</span>
            </button>
          )}
        </div>
      </div>

      {/* Guest Mode Notice */}
      {isGuest && (
        <div className="guest-limit-bar">
          <div>
            <strong>Limited Guest Mode</strong> — Keeping your latest {GUEST_LIMITS.maxRuns}{' '}
            runs. Sign in for unlimited history and full trend coaching.
          </div>
          <button
            type="button"
            className="btn btn-primary btn-xs"
            onClick={() =>
              onRequireLogin('Sign in to save unlimited session analytics & trend history.')
            }
          >
            <Lock size={13} />
            <span>Sign In</span>
          </button>
        </div>
      )}

      {/* KPI Row */}
      <div className="kpi-grid">
        <div className="kpi-card card">
          <div className="kpi-icon indigo">
            <Clock size={18} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Structured Time</span>
            <strong className="kpi-value">
              {formatHumanDuration(stats.totalActiveSec)}
            </strong>
            <span className="kpi-sub">
              {stats.totalRuns} total {stats.totalRuns === 1 ? 'run' : 'runs'}
            </span>
          </div>
        </div>

        <div className="kpi-card card">
          <div className="kpi-icon emerald">
            <Award size={18} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Avg Adherence</span>
            <strong className="kpi-value">{stats.avgAdherenceScore}%</strong>
            <span className="kpi-sub">
              {stats.completedRuns} fully completed
            </span>
          </div>
        </div>

        <div className="kpi-card card">
          <div className="kpi-icon amber">
            <PauseCircle size={18} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Avg Pauses / Run</span>
            <strong className="kpi-value">{stats.avgPausesPerRun}</strong>
            <span className="kpi-sub">
              ~{formatHumanDuration(stats.avgPausedSecPerRun)} paused/run
            </span>
          </div>
        </div>

        <div className="kpi-card card">
          <div className="kpi-icon cyan">
            <Flame size={18} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Active Streak</span>
            <strong className="kpi-value">
              {stats.streakDays} {stats.streakDays === 1 ? 'day' : 'days'}
            </strong>
            <span className="kpi-sub">
              {stats.bestTimeOfDay
                ? `Best: ${stats.bestTimeOfDay.label.split(' ')[0]}`
                : 'Complete a run today'}
            </span>
          </div>
        </div>
      </div>

      {/* Recommendations Panel */}
      <section className="card recs-section">
        <div className="panel-heading">
          <div className="panel-heading-left">
            <Sparkles size={18} className="accent-indigo" />
            <div>
              <h3>Recommendations for Your Next Run</h3>
              <p className="muted-text small">
                Generated automatically from your pause frequency, skips, and restarts.
              </p>
            </div>
          </div>
        </div>

        <div className="recs-grid">
          {recommendations.map((rec) => {
            const isApplied = appliedRecIds[rec.id];
            return (
              <div key={rec.id} className={`rec-card sev-${rec.severity}`}>
                <div className="rec-top">
                  <span className={`sev-pill sev-${rec.severity}`}>
                    {rec.metricLabel}
                  </span>
                </div>
                <h4>{rec.title}</h4>
                <p>{rec.description}</p>
                {rec.actionType !== 'info_only' && rec.actionLabel && (
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      isApplied ? 'btn-secondary' : 'btn-primary'
                    }`}
                    disabled={isApplied}
                    onClick={() => handleApply(rec)}
                  >
                    {isApplied ? (
                      <>
                        <CheckCircle2 size={14} />
                        <span>Applied to Schedule</span>
                      </>
                    ) : (
                      <>
                        <Wand2 size={14} />
                        <span>{rec.actionLabel}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Visual Charts Split */}
      <div className="analytics-charts-grid">
        {/* Left: Pauses & Adherence Trend */}
        <section className="card chart-card">
          <div className="panel-heading">
            <div className="panel-heading-left">
              <TrendingUp size={18} className="accent-cyan" />
              <div>
                <h3>Pause Frequency & Adherence Trend</h3>
                <p className="muted-text small">
                  Last {chartRuns.length} runs — lower bars mean smoother flow
                </p>
              </div>
            </div>
          </div>

          {chartRuns.length === 0 ? (
            <div className="empty-chart">
              Complete a run to populate trend analytics.
            </div>
          ) : (
            <div className="trend-chart-wrap">
              <div className="trend-bars">
                {chartRuns.map((run, idx) => {
                  const pausePct = Math.max(
                    8,
                    (run.totalPauses / maxPausesInChart) * 100
                  );
                  return (
                    <div key={run.id} className="trend-col">
                      <div className="trend-score-pill">{run.adherenceScore}%</div>
                      <div className="trend-bar-slot">
                        <div
                          className="trend-bar"
                          style={{ height: `${pausePct}%` }}
                          title={`${run.scheduleName}: ${run.totalPauses} pauses, ${run.adherenceScore}% adherence`}
                        >
                          <span className="trend-bar-val">{run.totalPauses}</span>
                        </div>
                      </div>
                      <span className="trend-col-label">Run {idx + 1}</span>
                    </div>
                  );
                })}
              </div>
              <div className="trend-legend">
                <span>
                  <i className="legend-dot amber" /> Pauses per run
                </span>
                <span>
                  <i className="legend-dot emerald" /> Top badge = Adherence %
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Right: Per-Block Friction Analysis */}
        <section className="card chart-card">
          <div className="panel-heading">
            <div className="panel-heading-left">
              <Activity size={18} className="accent-amber" />
              <div>
                <h3>
                  Block Friction:{' '}
                  {frictionSchedule ? frictionSchedule.name : 'No Schedule'}
                </h3>
                <p className="muted-text small">
                  Average pauses & paused time per timer block
                </p>
              </div>
            </div>
          </div>

          {blockFriction.length === 0 ? (
            <div className="empty-chart">No block data yet.</div>
          ) : (
            <div className="friction-list">
              {blockFriction.map((bf) => {
                const maxP = Math.max(
                  2,
                  ...blockFriction.map((x) => x.avgPauses)
                );
                const widthPct =
                  bf.runsSeen > 0
                    ? Math.max(6, (bf.avgPauses / maxP) * 100)
                    : 0;
                const color = COLOR_PALETTE[bf.color]?.hex || '#6366f1';
                return (
                  <div key={bf.blockId} className="friction-row">
                    <div className="friction-row-top">
                      <span className="friction-label">
                        <span
                          className="color-dot"
                          style={{ backgroundColor: color }}
                        />
                        {bf.label}
                      </span>
                      <span className="friction-metrics">
                        {bf.runsSeen > 0 ? (
                          <>
                            <strong>{bf.avgPauses}</strong> avg pauses ·{' '}
                            {formatHumanDuration(bf.avgPausedSec)} paused
                          </>
                        ) : (
                          'Not run yet'
                        )}
                      </span>
                    </div>
                    <div className="friction-track">
                      <div
                        className="friction-fill"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor:
                            bf.avgPauses >= 2
                              ? '#f43f5e'
                              : bf.avgPauses >= 1
                                ? '#f59e0b'
                                : '#10b981',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Run History Log */}
      <section className="card history-section">
        <div className="panel-heading">
          <h3>Session History</h3>
          <span className="muted-text small">
            {filteredRuns.length} recorded{' '}
            {filteredRuns.length === 1 ? 'session' : 'sessions'}
          </span>
        </div>

        {filteredRuns.length === 0 ? (
          <div className="empty-chart">
            No runs logged yet. Start any schedule from the Runner tab!
          </div>
        ) : (
          <div className="history-list">
            {filteredRuns.map((run) => {
              const isOpen = expandedRunId === run.id;
              return (
                <div key={run.id} className="history-item">
                  <div className="history-row">
                    <button
                      type="button"
                      className="history-expand-btn"
                      onClick={() =>
                        setExpandedRunId(isOpen ? null : run.id)
                      }
                    >
                      <div className="history-title-group">
                        <strong>{run.scheduleName}</strong>
                        <span className="muted-text small">
                          {formatShortDate(run.endedAt)} · {run.completedBlocks}/
                          {run.totalBlocks} blocks ·{' '}
                          {formatHumanDuration(run.actualActiveSec)}
                        </span>
                      </div>

                      <div className="history-badges">
                        <span className="meta-chip">
                          {run.totalPauses} pause{run.totalPauses === 1 ? '' : 's'}
                        </span>
                        <span
                          className={`score-pill ${
                            run.adherenceScore >= 85
                              ? 'high'
                              : run.adherenceScore >= 65
                                ? 'mid'
                                : 'low'
                          }`}
                        >
                          {run.adherenceScore}%
                        </span>
                        {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </div>
                    </button>

                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => onShareRun(run)}
                      title="Share this run's progress card"
                    >
                      <Share2 size={14} />
                    </button>
                  </div>

                  {isOpen && (
                    <div className="history-details">
                      <table className="stats-table">
                        <thead>
                          <tr>
                            <th>Block</th>
                            <th>Planned</th>
                            <th>Actual</th>
                            <th>Pauses</th>
                            <th>Paused Time</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {run.blockStats.map((bs) => (
                            <tr key={`${run.id}-${bs.blockId}`}>
                              <td>
                                <span
                                  className="color-dot"
                                  style={{
                                    backgroundColor:
                                      COLOR_PALETTE[bs.color]?.hex || '#6366f1',
                                  }}
                                />{' '}
                                {bs.label}
                              </td>
                              <td>{formatHumanDuration(bs.plannedSec)}</td>
                              <td>{formatHumanDuration(bs.actualElapsedSec)}</td>
                              <td>{bs.pauseCount}</td>
                              <td>{formatHumanDuration(bs.pausedSec)}</td>
                              <td>
                                {bs.completed ? (
                                  <span className="status-ok">Completed</span>
                                ) : bs.skipped ? (
                                  <span className="status-warn">Skipped</span>
                                ) : (
                                  <span className="muted-text">Partial</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
