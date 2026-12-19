import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Edit3,
  Lock,
  Play,
  Plus,
  Save,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS, COLOR_PALETTE, RINGTONE_LABELS } from '../data/presets';
import {
  AlertMode,
  AppSettings,
  BlockCategory,
  BlockColor,
  RingtoneId,
  Schedule,
  TimerBlock,
} from '../types';
import { playRingtone, speakAnnouncement, unlockAudioEngine } from '../utils/audio';
import { GUEST_LIMITS } from '../utils/auth';
import { createId, formatHumanDuration, getScheduleTotalSeconds } from '../utils/format';

interface SchedulesViewProps {
  schedules: Schedule[];
  activeScheduleId: string;
  editingSchedule: Schedule | null;
  settings: AppSettings;
  isGuest: boolean;
  onRequireLogin: (reason: string) => void;
  onOpenQuickCapture: () => void;
  onStartEditing: (schedule: Schedule | null) => void;
  onSaveSchedule: (schedule: Schedule, makeActive?: boolean) => void;
  onDuplicateSchedule: (schedule: Schedule) => void;
  onDeleteSchedule: (id: string) => void;
  onLoadAndRun: (id: string) => void;
  onShareSchedule: (schedule: Schedule) => void;
  onImportSchedules: (imported: Schedule[]) => void;
}

const COLOR_KEYS = Object.keys(COLOR_PALETTE) as BlockColor[];
const CATEGORY_KEYS = Object.keys(CATEGORY_LABELS) as BlockCategory[];
const RINGTONE_KEYS = Object.keys(RINGTONE_LABELS) as RingtoneId[];

function createBlankBlock(index: number): TimerBlock {
  const colors: BlockColor[] = ['indigo', 'cyan', 'emerald', 'amber', 'violet', 'rose'];
  return {
    id: createId('b'),
    label: `Timer Block ${index + 1}`,
    durationSec: 15 * 60,
    category: 'focus',
    color: colors[index % colors.length],
    alertMode: 'both',
    ringtone: 'chime',
    notes: '',
    autoAdvance: true,
  };
}

function createBlankSchedule(): Schedule {
  const now = Date.now();
  return {
    id: createId('sched'),
    name: 'New 2-Hour Structure',
    description: 'Custom sequence of alarmed timer blocks.',
    tags: ['Custom'],
    createdAt: now,
    updatedAt: now,
    blocks: [
      {
        id: createId('b'),
        label: 'Kickoff & Planning',
        durationSec: 10 * 60,
        category: 'prep',
        color: 'cyan',
        alertMode: 'both',
        ringtone: 'chime',
        notes: 'Define clear goals before starting.',
        autoAdvance: true,
      },
      {
        id: createId('b'),
        label: 'Focus Block 1',
        durationSec: 45 * 60,
        category: 'focus',
        color: 'indigo',
        alertMode: 'both',
        ringtone: 'zenBell',
        notes: '',
        autoAdvance: true,
      },
      {
        id: createId('b'),
        label: 'Break & Stretch',
        durationSec: 10 * 60,
        category: 'break',
        color: 'emerald',
        alertMode: 'both',
        ringtone: 'softTap',
        notes: '',
        autoAdvance: true,
      },
    ],
  };
}

export const SchedulesView: React.FC<SchedulesViewProps> = ({
  schedules,
  activeScheduleId,
  editingSchedule,
  settings,
  isGuest,
  onRequireLogin,
  onOpenQuickCapture,
  onStartEditing,
  onSaveSchedule,
  onDuplicateSchedule,
  onDeleteSchedule,
  onLoadAndRun,
  onShareSchedule,
  onImportSchedules,
}) => {
  const [draft, setDraft] = useState<Schedule | null>(editingSchedule);
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(
    editingSchedule?.blocks[0]?.id ?? null
  );
  const [tagInput, setTagInput] = useState(editingSchedule?.tags.join(', ') ?? '');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Keep draft synced when parent triggers edit from RunnerView
  React.useEffect(() => {
    if (editingSchedule) {
      setDraft(JSON.parse(JSON.stringify(editingSchedule)) as Schedule);
      setExpandedBlockId(editingSchedule.blocks[0]?.id ?? null);
      setTagInput(editingSchedule.tags.join(', '));
    } else {
      setDraft(null);
    }
  }, [editingSchedule]);

  const openNewSchedule = () => {
    if (isGuest && schedules.length >= GUEST_LIMITS.maxSchedules) {
      onRequireLogin(
        `Limited Guest Mode allows up to ${GUEST_LIMITS.maxSchedules} saved schedules. Sign in with Google or a progressy account for unlimited schedules!`
      );
      return;
    }
    const fresh = createBlankSchedule();
    onStartEditing(fresh);
  };

  const updateBlock = (blockId: string, patch: Partial<TimerBlock>) => {
    if (!draft) return;
    setDraft({
      ...draft,
      blocks: draft.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
    });
  };

  const setBlockHMS = (blockId: string, h: number, m: number, s: number) => {
    const total = Math.max(5, Math.max(0, h) * 3600 + Math.max(0, m) * 60 + Math.max(0, s));
    updateBlock(blockId, { durationSec: total });
  };

  const addBlock = () => {
    if (!draft) return;
    const next = createBlankBlock(draft.blocks.length);
    setDraft({ ...draft, blocks: [...draft.blocks, next] });
    setExpandedBlockId(next.id);
  };

  const duplicateBlock = (block: TimerBlock) => {
    if (!draft) return;
    const idx = draft.blocks.findIndex((b) => b.id === block.id);
    const copy: TimerBlock = {
      ...block,
      id: createId('b'),
      label: `${block.label} (Copy)`,
    };
    const nextBlocks = [...draft.blocks];
    nextBlocks.splice(idx + 1, 0, copy);
    setDraft({ ...draft, blocks: nextBlocks });
    setExpandedBlockId(copy.id);
  };

  const removeBlock = (blockId: string) => {
    if (!draft || draft.blocks.length <= 1) return;
    setDraft({
      ...draft,
      blocks: draft.blocks.filter((b) => b.id !== blockId),
    });
  };

  const moveBlock = (index: number, direction: -1 | 1) => {
    if (!draft) return;
    const target = index + direction;
    if (target < 0 || target >= draft.blocks.length) return;
    const nextBlocks = [...draft.blocks];
    const [moved] = nextBlocks.splice(index, 1);
    nextBlocks.splice(target, 0, moved);
    setDraft({ ...draft, blocks: nextBlocks });
  };

  const handleSave = (asCopy = false, runNow = false) => {
    if (!draft) return;
    if (
      asCopy &&
      isGuest &&
      schedules.length >= GUEST_LIMITS.maxSchedules
    ) {
      onRequireLogin(
        `Guest Mode is limited to ${GUEST_LIMITS.maxSchedules} schedules. Sign in to save unlimited copies!`
      );
      return;
    }
    const cleanedTags = tagInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const now = Date.now();
    const toSave: Schedule = {
      ...draft,
      id: asCopy ? createId('sched') : draft.id,
      name: asCopy ? `${draft.name.trim() || 'Untitled'} (Copy)` : draft.name.trim() || 'Untitled Schedule',
      tags: cleanedTags,
      createdAt: asCopy ? now : draft.createdAt,
      updatedAt: now,
    };
    onSaveSchedule(toSave, runNow);
    onStartEditing(null);
  };

  const handleExportAll = () => {
    const blob = new Blob([JSON.stringify(schedules, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `progressy-schedules-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const list: Schedule[] = Array.isArray(parsed) ? parsed : [parsed];
        const valid = list.filter(
          (s) => s && typeof s.name === 'string' && Array.isArray(s.blocks) && s.blocks.length > 0
        );
        if (valid.length === 0) {
          setImportError('No valid progressy schedules found in that file.');
          return;
        }
        onImportSchedules(valid);
        setImportError(null);
      } catch {
        setImportError('Could not parse JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // --- EDITOR MODE ---
  if (draft) {
    const totalSec = getScheduleTotalSeconds(draft.blocks);
    return (
      <div className="editor-view">
        <div className="editor-header card">
          <div className="editor-header-top">
            <div>
              <h2>Edit Time Structure</h2>
              <p className="muted-text">
                Customize each timer’s label, duration, voice announcement, and chime.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onStartEditing(null)}
            >
              <X size={16} />
              <span>Cancel</span>
            </button>
          </div>

          <div className="editor-meta-grid">
            <div className="form-group">
              <label htmlFor="sched-name">Schedule Name</label>
              <input
                id="sched-name"
                type="text"
                className="text-input"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="e.g., 2-Hour Deep Work Block"
              />
            </div>

            <div className="form-group">
              <label htmlFor="sched-tags">Tags (comma separated)</label>
              <input
                id="sched-tags"
                type="text"
                className="text-input"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder="Deep Work, 2 Hours, Morning"
              />
            </div>

            <div className="form-group form-span-2">
              <label htmlFor="sched-desc">Description</label>
              <input
                id="sched-desc"
                type="text"
                className="text-input"
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder="What is the goal of this time structure?"
              />
            </div>
          </div>

          {/* Live Total Duration & Timeline Preview */}
          <div className="editor-timeline-preview">
            <div className="editor-timeline-meta">
              <span>
                <strong>{draft.blocks.length}</strong> timer blocks
              </span>
              <span className="duration-pill">
                Total: {formatHumanDuration(totalSec)}
              </span>
            </div>
            <div className="proportional-bar">
              {draft.blocks.map((b) => (
                <div
                  key={b.id}
                  className="prop-seg"
                  style={{
                    width: `${Math.max(4, (b.durationSec / Math.max(1, totalSec)) * 100)}%`,
                    backgroundColor: COLOR_PALETTE[b.color]?.hex || '#6366f1',
                  }}
                  title={`${b.label}: ${formatHumanDuration(b.durationSec)}`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Blocks List */}
        <div className="editor-blocks-list">
          {draft.blocks.map((block, idx) => {
            const isExpanded = expandedBlockId === block.id;
            const bColor = COLOR_PALETTE[block.color] || COLOR_PALETTE.indigo;
            const hrs = Math.floor(block.durationSec / 3600);
            const mins = Math.floor((block.durationSec % 3600) / 60);
            const secs = block.durationSec % 60;

            return (
              <div
                key={block.id}
                className={`editor-block-card card ${isExpanded ? 'is-expanded' : ''}`}
                style={{ borderLeftColor: bColor.hex }}
              >
                <div className="editor-block-summary">
                  <button
                    type="button"
                    className="editor-block-toggle"
                    onClick={() =>
                      setExpandedBlockId(isExpanded ? null : block.id)
                    }
                  >
                    <span
                      className="queue-index"
                      style={{ backgroundColor: bColor.soft, color: bColor.hex }}
                    >
                      {idx + 1}
                    </span>
                    <div className="editor-block-title-wrap">
                      <strong>{block.label || 'Untitled Block'}</strong>
                      <span className="muted-text small">
                        {formatHumanDuration(block.durationSec)} •{' '}
                        {CATEGORY_LABELS[block.category]} •{' '}
                        {block.alertMode === 'both'
                          ? `Voice + ${RINGTONE_LABELS[block.ringtone]}`
                          : block.alertMode === 'tts'
                            ? 'Voice TTS'
                            : block.alertMode === 'ringtone'
                              ? RINGTONE_LABELS[block.ringtone]
                              : 'Silent'}
                      </span>
                    </div>
                  </button>

                  <div className="editor-block-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => moveBlock(idx, -1)}
                      disabled={idx === 0}
                      title="Move up"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => moveBlock(idx, 1)}
                      disabled={idx === draft.blocks.length - 1}
                      title="Move down"
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => duplicateBlock(block)}
                      title="Duplicate block"
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-xs"
                      onClick={() => removeBlock(block.id)}
                      disabled={draft.blocks.length <= 1}
                      title="Delete block"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="editor-block-details">
                    <div className="details-grid">
                      <div className="form-group">
                        <label>Block Label</label>
                        <input
                          type="text"
                          className="text-input"
                          value={block.label}
                          onChange={(e) =>
                            updateBlock(block.id, { label: e.target.value })
                          }
                          placeholder="e.g., Deep Focus Sprint 1"
                        />
                      </div>

                      <div className="form-group">
                        <label>Category</label>
                        <select
                          className="select-input"
                          value={block.category}
                          onChange={(e) =>
                            updateBlock(block.id, {
                              category: e.target.value as BlockCategory,
                            })
                          }
                        >
                          {CATEGORY_KEYS.map((k) => (
                            <option key={k} value={k}>
                              {CATEGORY_LABELS[k]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Duration controls */}
                    <div className="form-group">
                      <label>Duration</label>
                      <div className="duration-inputs-row">
                        <div className="hms-field">
                          <input
                            type="number"
                            min={0}
                            max={12}
                            className="text-input mono-input"
                            value={hrs}
                            onChange={(e) =>
                              setBlockHMS(block.id, Number(e.target.value), mins, secs)
                            }
                          />
                          <span>hr</span>
                        </div>
                        <div className="hms-field">
                          <input
                            type="number"
                            min={0}
                            max={59}
                            className="text-input mono-input"
                            value={mins}
                            onChange={(e) =>
                              setBlockHMS(block.id, hrs, Number(e.target.value), secs)
                            }
                          />
                          <span>min</span>
                        </div>
                        <div className="hms-field">
                          <input
                            type="number"
                            min={0}
                            max={59}
                            className="text-input mono-input"
                            value={secs}
                            onChange={(e) =>
                              setBlockHMS(block.id, hrs, mins, Number(e.target.value))
                            }
                          />
                          <span>sec</span>
                        </div>
                        <div className="quick-dur-chips">
                          {[
                            { label: '30s', sec: 30 },
                            { label: '5m', sec: 300 },
                            { label: '10m', sec: 600 },
                            { label: '25m', sec: 1500 },
                            { label: '45m', sec: 2700 },
                          ].map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              className="chip-btn"
                              onClick={() =>
                                updateBlock(block.id, { durationSec: preset.sec })
                              }
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Color Swatches */}
                    <div className="form-group">
                      <label>Color Accent</label>
                      <div className="swatch-row">
                        {COLOR_KEYS.map((ck) => (
                          <button
                            key={ck}
                            type="button"
                            className={`color-swatch ${
                              block.color === ck ? 'is-selected' : ''
                            }`}
                            style={{ backgroundColor: COLOR_PALETTE[ck].hex }}
                            title={COLOR_PALETTE[ck].label}
                            onClick={() => updateBlock(block.id, { color: ck })}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Alert Settings */}
                    <div className="details-grid">
                      <div className="form-group">
                        <label>Alert Mode (when timer ends)</label>
                        <select
                          className="select-input"
                          value={block.alertMode}
                          onChange={(e) =>
                            updateBlock(block.id, {
                              alertMode: e.target.value as AlertMode,
                            })
                          }
                        >
                          <option value="both">Voice (TTS) + Ringtone Chime</option>
                          <option value="tts">Voice Announcement Only (TTS)</option>
                          <option value="ringtone">Ringtone Chime Only</option>
                          <option value="silent">Visual / Vibrate Only</option>
                        </select>
                      </div>

                      <div className="form-group">
                        <label>Ringtone Sound</label>
                        <div className="ringtone-row">
                          <select
                            className="select-input"
                            value={block.ringtone}
                            disabled={
                              block.alertMode === 'tts' || block.alertMode === 'silent'
                            }
                            onChange={(e) =>
                              updateBlock(block.id, {
                                ringtone: e.target.value as RingtoneId,
                              })
                            }
                          >
                            {RINGTONE_KEYS.map((rk) => (
                              <option key={rk} value={rk}>
                                {RINGTONE_LABELS[rk]}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              unlockAudioEngine();
                              playRingtone(block.ringtone);
                            }}
                            title="Preview ringtone"
                          >
                            <Volume2 size={14} />
                            <span>Test</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Custom TTS Announcement */}
                    <div className="form-group">
                      <label>
                        Custom Voice Announcement{' '}
                        <span className="muted-inline">
                          (optional — speaks only your custom script instead of the default prompt)
                        </span>
                      </label>
                      <div className="ringtone-row">
                        <input
                          type="text"
                          className="text-input"
                          value={block.customAnnouncement || ''}
                          onChange={(e) =>
                            updateBlock(block.id, {
                              customAnnouncement: e.target.value,
                            })
                          }
                          placeholder={`Auto: "${block.label} is complete. Starting next block..."`}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            const sample =
                              block.customAnnouncement?.trim() ||
                              `${block.label} is complete. Moving to your next scheduled timer.`;
                            speakAnnouncement(sample, {
                              ...settings,
                              masterMute: false,
                            });
                          }}
                        >
                          <Volume2 size={14} />
                          <span>Speak</span>
                        </button>
                      </div>
                    </div>

                    {/* Notes + Voice Prompt + Auto-Advance */}
                    <div className="details-grid">
                      <div className="form-group">
                        <label>Focus Cue / Notes</label>
                        <input
                          type="text"
                          className="text-input"
                          value={block.notes || ''}
                          onChange={(e) =>
                            updateBlock(block.id, { notes: e.target.value })
                          }
                          placeholder="Displayed while this block is running..."
                        />
                      </div>

                      <div className="form-group">
                        <label>Voice Prompt Upon Ring</label>
                        <select
                          className="select-input"
                          value={block.voicePromptOverride || 'inherit'}
                          onChange={(e) =>
                            updateBlock(block.id, {
                              voicePromptOverride: e.target.value as
                                | 'inherit'
                                | 'on'
                                | 'off',
                            })
                          }
                        >
                          <option value="inherit">
                            Use App Default ({settings.voicePromptEnabled ? 'On' : 'Off'})
                          </option>
                          <option value="on">Always Prompt (“OK” / “Hold on”)</option>
                          <option value="off">No Prompt (Immediate Transition)</option>
                        </select>
                      </div>
                    </div>

                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={block.autoAdvance}
                        onChange={(e) =>
                          updateBlock(block.id, {
                            autoAdvance: e.target.checked,
                          })
                        }
                      />
                      <span>Automatically start next timer when finished</span>
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Editor Sticky Footer Actions */}
        <div className="editor-footer card">
          <button type="button" className="btn btn-secondary" onClick={addBlock}>
            <Plus size={16} />
            <span>Add Timer Block</span>
          </button>

          <div className="editor-save-group">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => handleSave(true, false)}
            >
              <Copy size={15} />
              <span>Save as Copy</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => handleSave(false, false)}
            >
              <Save size={15} />
              <span>Save Schedule</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleSave(false, true)}
            >
              <Play size={15} />
              <span>Save & Run</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- SCHEDULE LIBRARY MODE ---
  return (
    <div className="library-view">
      <div className="section-header-row">
        <div>
          <h2>Saved Schedules</h2>
          <p className="muted-text">
            Load, edit, duplicate, or create sequenced alarm structures for any block of time.
          </p>
        </div>

        <div className="library-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => fileInputRef.current?.click()}
            title="Import schedules from JSON"
          >
            <Upload size={15} />
            <span>Import</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={handleImportFile}
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={handleExportAll}
            title="Export all schedules as JSON"
          >
            <Download size={15} />
            <span>Export</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenQuickCapture}
            title="Speak or type unstructured tasks and time frames"
          >
            <Sparkles size={15} />
            <span>Speak / Type</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={openNewSchedule}>
            <Plus size={16} />
            <span>New Schedule</span>
          </button>
        </div>
      </div>

      {importError && <div className="error-banner">{importError}</div>}

      {isGuest && (
        <div className="guest-limit-bar">
          <div>
            <strong>Limited Guest Mode</strong> — {schedules.length} /{' '}
            {GUEST_LIMITS.maxSchedules} schedules used. Sign in with Google or a progressy account for unlimited schedules.
          </div>
          <button
            type="button"
            className="btn btn-primary btn-xs"
            onClick={() =>
              onRequireLogin('Sign in to unlock unlimited saved & duplicated schedules.')
            }
          >
            <Lock size={13} />
            <span>Sign In</span>
          </button>
        </div>
      )}

      <div className="schedule-cards-grid">
        {schedules.map((sched) => {
          const totalSec = getScheduleTotalSeconds(sched.blocks);
          const isActive = sched.id === activeScheduleId;
          return (
            <article
              key={sched.id}
              className={`schedule-card card ${isActive ? 'is-active-card' : ''}`}
            >
              <div className="schedule-card-top">
                <div>
                  <div className="schedule-card-badges">
                    {isActive && <span className="active-pill">Loaded</span>}
                    <span className="duration-pill">{formatHumanDuration(totalSec)}</span>
                    <span className="meta-chip">{sched.blocks.length} blocks</span>
                  </div>
                  <h3>{sched.name}</h3>
                </div>
              </div>

              {sched.description && (
                <p className="schedule-card-desc">{sched.description}</p>
              )}

              {/* Mini proportional timeline */}
              <div className="proportional-bar compact">
                {sched.blocks.map((b) => (
                  <div
                    key={b.id}
                    className="prop-seg"
                    style={{
                      width: `${Math.max(4, (b.durationSec / Math.max(1, totalSec)) * 100)}%`,
                      backgroundColor: COLOR_PALETTE[b.color]?.hex || '#6366f1',
                    }}
                    title={`${b.label} (${formatHumanDuration(b.durationSec)})`}
                  />
                ))}
              </div>

              {/* Block chips preview */}
              <div className="block-preview-chips">
                {sched.blocks.slice(0, 4).map((b) => (
                  <span key={b.id} className="preview-chip">
                    <span
                      className="color-dot"
                      style={{ backgroundColor: COLOR_PALETTE[b.color]?.hex }}
                    />
                    {b.label} · {formatHumanDuration(b.durationSec)}
                  </span>
                ))}
                {sched.blocks.length > 4 && (
                  <span className="preview-chip muted">
                    +{sched.blocks.length - 4} more
                  </span>
                )}
              </div>

              <div className="schedule-card-footer">
                <div className="schedule-card-primary-btns">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onLoadAndRun(sched.id)}
                  >
                    <Play size={14} />
                    <span>Load</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onStartEditing(sched)}
                  >
                    <Edit3 size={14} />
                    <span>Edit</span>
                  </button>
                </div>

                <div className="schedule-card-icon-btns">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onDuplicateSchedule(sched)}
                    title="Duplicate schedule"
                    aria-label="Duplicate schedule"
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onShareSchedule(sched)}
                    title="Share schedule with friends"
                    aria-label="Share schedule"
                  >
                    <Share2 size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-sm"
                    onClick={() => onDeleteSchedule(sched.id)}
                    disabled={schedules.length <= 1}
                    title="Delete schedule"
                    aria-label="Delete schedule"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
