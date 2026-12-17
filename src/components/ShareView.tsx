import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Link2,
  Lock,
  Play,
  Share2,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { COLOR_PALETTE } from '../data/presets';
import { RunRecord, Schedule, SharedPayload } from '../types';
import {
  formatHumanDuration,
  formatShortDate,
  getScheduleTotalSeconds,
} from '../utils/format';
import {
  buildProgressShareText,
  renderShareCardDataUrl,
  shareProgressWithFriends,
} from '../utils/shareCard';
import { buildShareLink } from '../utils/storage';

interface ShareViewProps {
  schedules: Schedule[];
  runs: RunRecord[];
  defaultName: string;
  isGuest: boolean;
  initialRunId?: string | null;
  initialScheduleId?: string | null;
  onUpdateDefaultName: (name: string) => void;
  onRequireLogin: (reason: string) => void;
}

export const ShareView: React.FC<ShareViewProps> = ({
  schedules,
  runs,
  defaultName,
  isGuest,
  initialRunId,
  initialScheduleId,
  onUpdateDefaultName,
  onRequireLogin,
}) => {
  const [mode, setMode] = useState<'progress' | 'schedule'>(
    initialScheduleId && !initialRunId
      ? 'schedule'
      : runs.length > 0
        ? 'progress'
        : 'schedule'
  );
  const [selectedRunId, setSelectedRunId] = useState<string>(
    initialRunId || runs[0]?.id || ''
  );
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>(
    initialScheduleId || schedules[0]?.id || ''
  );
  const [senderName, setSenderName] = useState(defaultName);
  const [cardUrl, setCardUrl] = useState<string>('');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (initialRunId) {
      setMode('progress');
      setSelectedRunId(initialRunId);
    } else if (initialScheduleId) {
      setMode('schedule');
      setSelectedScheduleId(initialScheduleId);
    }
  }, [initialRunId, initialScheduleId]);

  const activeRun = useMemo(() => {
    if (mode !== 'progress') return undefined;
    return runs.find((r) => r.id === selectedRunId) || runs[0];
  }, [mode, runs, selectedRunId]);

  const activeSchedule = useMemo(() => {
    if (mode === 'progress' && activeRun) {
      const found = schedules.find((s) => s.id === activeRun.scheduleId);
      if (found) return found;
      // Reconstruct schedule preview from run record if original was deleted
      return {
        id: activeRun.scheduleId,
        name: activeRun.scheduleName,
        description: 'Shared from a completed progressy run.',
        tags: ['Shared'],
        createdAt: activeRun.startedAt,
        updatedAt: activeRun.endedAt,
        blocks: activeRun.blockStats.map((bs) => ({
          id: bs.blockId,
          label: bs.label,
          durationSec: bs.plannedSec,
          category: bs.category,
          color: bs.color,
          alertMode: 'both' as const,
          ringtone: 'chime' as const,
          autoAdvance: true,
        })),
      };
    }
    return schedules.find((s) => s.id === selectedScheduleId) || schedules[0];
  }, [mode, activeRun, schedules, selectedScheduleId]);

  const sharePayload = useMemo<SharedPayload | null>(() => {
    if (!activeSchedule) return null;
    return {
      version: 1,
      type: mode === 'progress' && activeRun ? 'progress' : 'schedule',
      senderName: senderName.trim() || 'progressy User',
      sharedAt: Date.now(),
      schedule: activeSchedule,
      run: mode === 'progress' ? activeRun : undefined,
    };
  }, [activeSchedule, mode, activeRun, senderName]);

  const shareLink = useMemo(() => {
    if (!sharePayload) return '';
    return buildShareLink(sharePayload);
  }, [sharePayload]);

  const shareText = useMemo(() => {
    if (!activeSchedule) return '';
    return buildProgressShareText(
      senderName,
      activeSchedule,
      mode === 'progress' ? activeRun : undefined
    );
  }, [senderName, activeSchedule, mode, activeRun]);

  useEffect(() => {
    if (!activeSchedule) return;
    const dataUrl = renderShareCardDataUrl(
      senderName,
      activeSchedule,
      mode === 'progress' ? activeRun : undefined
    );
    setCardUrl(dataUrl);
  }, [senderName, activeSchedule, mode, activeRun]);

  const flash = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2600);
  };

  const guardGuestShare = (): boolean => {
    if (isGuest) {
      onRequireLogin(
        'Sign in with Google or a progressy account to share progress cards and interactive links with friends.'
      );
      return true;
    }
    return false;
  };

  const handleNativeShare = async () => {
    if (guardGuestShare() || !activeSchedule) return;
    const outcome = await shareProgressWithFriends({
      senderName,
      schedule: activeSchedule,
      run: mode === 'progress' ? activeRun : undefined,
      shareUrl: shareLink,
      cardDataUrl: cardUrl,
    });
    flash(
      outcome === 'shared'
        ? 'Opened share sheet!'
        : 'Copied progress & interactive link to clipboard!'
    );
  };

  const handleCopyLink = async () => {
    if (guardGuestShare()) return;
    await navigator.clipboard.writeText(shareLink);
    flash('Interactive friend link copied!');
  };

  const handleCopyText = async () => {
    if (guardGuestShare()) return;
    await navigator.clipboard.writeText(`${shareText}\n\n${shareLink}`);
    flash('Progress summary copied for chat!');
  };

  const handleDownloadCard = () => {
    if (guardGuestShare() || !cardUrl || !activeSchedule) return;
    const a = document.createElement('a');
    a.href = cardUrl;
    a.download = `progressy-${activeSchedule.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}.png`;
    a.click();
    flash('Progress card PNG downloaded!');
  };

  return (
    <div className="share-view">
      <div className="section-header-row">
        <div>
          <h2>Share Progress with Friends</h2>
          <p className="muted-text">
            Export a visual progress card, copy a chat-ready recap, or send an interactive link so friends can load and try your exact schedule.
          </p>
        </div>
      </div>

      {isGuest && (
        <div className="guest-limit-bar">
          <div>
            <strong>Limited Guest Mode</strong> — Preview your progressy card below. Sign in with Google or a progressy account to export cards & send friend links.
          </div>
          <button
            type="button"
            className="btn btn-primary btn-xs"
            onClick={() =>
              onRequireLogin('Sign in to share your progressy cards and links with friends.')
            }
          >
            <Lock size={13} />
            <span>Sign In to Share</span>
          </button>
        </div>
      )}

      <div className="share-grid">
        {/* Left: Configuration */}
        <section className="card share-config">
          <div className="segmented-tabs">
            <button
              type="button"
              className={mode === 'progress' ? 'is-active' : ''}
              onClick={() => setMode('progress')}
              disabled={runs.length === 0}
            >
              Session Progress
            </button>
            <button
              type="button"
              className={mode === 'schedule' ? 'is-active' : ''}
              onClick={() => setMode('schedule')}
            >
              Schedule Template
            </button>
          </div>

          <div className="form-group">
            <label htmlFor="share-name">
              <User size={13} /> Your Display Name
            </label>
            <input
              id="share-name"
              type="text"
              className="text-input"
              value={senderName}
              onChange={(e) => {
                setSenderName(e.target.value);
                onUpdateDefaultName(e.target.value);
              }}
              placeholder="Your name or handle"
            />
          </div>

          {mode === 'progress' ? (
            <div className="form-group">
              <label htmlFor="share-run-select">Select Completed Session</label>
              <select
                id="share-run-select"
                className="select-input"
                value={activeRun?.id || ''}
                onChange={(e) => setSelectedRunId(e.target.value)}
              >
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.scheduleName} — {r.adherenceScore}% ({formatShortDate(r.endedAt)})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="form-group">
              <label htmlFor="share-sched-select">Select Schedule to Share</label>
              <select
                id="share-sched-select"
                className="select-input"
                value={activeSchedule?.id || ''}
                onChange={(e) => setSelectedScheduleId(e.target.value)}
              >
                {schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({formatHumanDuration(getScheduleTotalSeconds(s.blocks))})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Chat Recap Preview */}
          <div className="form-group">
            <label>Message Preview</label>
            <pre className="share-text-preview">{shareText}</pre>
          </div>

          {/* Action Buttons */}
          <div className="share-actions-stack">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleNativeShare}
            >
              <Share2 size={16} />
              <span>Share with Friends</span>
            </button>

            <div className="share-actions-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleCopyLink}
              >
                <Link2 size={15} />
                <span>Copy Interactive Link</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleCopyText}
              >
                <Copy size={15} />
                <span>Copy Text</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleDownloadCard}
              >
                <Download size={15} />
                <span>Save PNG Card</span>
              </button>
            </div>
          </div>

          {feedback && (
            <div className="toast-inline">
              <Check size={15} />
              <span>{feedback}</span>
            </div>
          )}
        </section>

        {/* Right: Visual Progress Card Preview */}
        <section className="card share-preview-panel">
          <div className="panel-heading">
            <div className="panel-heading-left">
              <Sparkles size={17} className="accent-cyan" />
              <h3>Live Shareable Card</h3>
            </div>
            <span className="meta-chip">1080 × 640 PNG</span>
          </div>

          {cardUrl ? (
            <div className="share-card-frame">
              <img
                src={cardUrl}
                alt="progressy shareable progress card"
                className="share-card-img"
              />
            </div>
          ) : (
            <div className="empty-chart">Generating card…</div>
          )}

          <p className="muted-text small">
            Anyone opening your interactive link sees your progress card and can import your exact alarmed schedule into their own progressy app in one tap.
          </p>
        </section>
      </div>
    </div>
  );
};

interface SharedImportModalProps {
  payload: SharedPayload;
  onImport: (schedule: Schedule, runNow: boolean) => void;
  onClose: () => void;
}

export const SharedImportModal: React.FC<SharedImportModalProps> = ({
  payload,
  onImport,
  onClose,
}) => {
  const totalSec = getScheduleTotalSeconds(payload.schedule.blocks);
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card card">
        <div className="modal-header">
          <div>
            <span className="active-pill">
              Shared by {payload.senderName}
            </span>
            <h2>{payload.schedule.name}</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {payload.run && (
          <div className="completed-stats-grid">
            <div className="mini-stat">
              <span className="mini-stat-label">Adherence</span>
              <span className="mini-stat-val accent-emerald">
                {payload.run.adherenceScore}%
              </span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-label">Structured</span>
              <span className="mini-stat-val">
                {formatHumanDuration(payload.run.actualActiveSec)}
              </span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-label">Pauses</span>
              <span className="mini-stat-val">{payload.run.totalPauses}</span>
            </div>
          </div>
        )}

        <div className="shared-blocks-preview">
          <div className="muted-text small">
            {payload.schedule.blocks.length} timer blocks ·{' '}
            {formatHumanDuration(totalSec)} total
          </div>
          <div className="proportional-bar compact">
            {payload.schedule.blocks.map((b) => (
              <div
                key={b.id}
                className="prop-seg"
                style={{
                  width: `${Math.max(4, (b.durationSec / Math.max(1, totalSec)) * 100)}%`,
                  backgroundColor: COLOR_PALETTE[b.color]?.hex || '#6366f1',
                }}
              />
            ))}
          </div>
          <ul className="shared-block-list">
            {payload.schedule.blocks.map((b, i) => (
              <li key={b.id}>
                <span>
                  {i + 1}. {b.label}
                </span>
                <strong>{formatHumanDuration(b.durationSec)}</strong>
              </li>
            ))}
          </ul>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onImport(payload.schedule, false)}
          >
            Save to My Schedules
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onImport(payload.schedule, true)}
          >
            <Play size={15} />
            <span>Import & Run Now</span>
          </button>
        </div>
      </div>
    </div>
  );
};
