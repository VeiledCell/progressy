import React, { useEffect, useRef, useState } from 'react';
import {
  Edit3,
  Mic,
  MicOff,
  Minus,
  Play,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS, COLOR_PALETTE } from '../data/presets';
import { AppSettings, Schedule, TimerBlock } from '../types';
import { formatHumanDuration, getScheduleTotalSeconds } from '../utils/format';
import {
  ParsedScheduleResult,
  parseUnstructuredSchedule,
  parseWithAIBoost,
} from '../utils/naturalParser';
import { isVoiceRecognitionSupported } from '../utils/voicePrompt';

interface QuickCaptureModalProps {
  settings: AppSettings;
  onSave: (schedule: Schedule, startImmediately: boolean) => void;
  onOpenInEditor: (schedule: Schedule) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

const EXAMPLE_PROMPTS = [
  {
    label: '2-Hour Sprint',
    text: 'Over the next 2 hours: 10m inbox zero, 45m finish Q3 slide deck, 10 min coffee break, 45 min budget spreadsheet, then 10m wrap up notes',
  },
  {
    label: '90m Brain Dump',
    text: 'I have 90 minutes to prep my desk, study biology, take a short stretch break, and outline my essay',
  },
  {
    label: 'Clock Times',
    text: '2:00 to 2:20 emails, 2:20 to 3:10 deep coding, 3:10 to 3:25 walk outside, then 25m PR reviews',
  },
];

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: {
    resultIndex: number;
    results: ArrayLike<{
      isFinal: boolean;
      0: { transcript: string };
    }>;
  }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type BrowserSpeechCtor = new () => BrowserSpeechRecognition;

export const QuickCaptureModal: React.FC<QuickCaptureModalProps> = ({
  settings,
  onSave,
  onOpenInEditor,
  onOpenSettings,
  onClose,
}) => {
  const [rawText, setRawText] = useState('');
  const [interimSpeech, setInterimSpeech] = useState('');
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedScheduleResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const userManuallyEditedDraftRef = useRef(false);
  const micSupported = isVoiceRecognitionSupported();

  // Live instant local parsing as user speaks or types
  useEffect(() => {
    const combined = `${rawText} ${interimSpeech}`.trim();
    if (!combined) {
      setParsed(null);
      return;
    }
    if (userManuallyEditedDraftRef.current) return;
    const result = parseUnstructuredSchedule(combined);
    setParsed(result);
  }, [rawText, interimSpeech]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  const stopDictation = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    setListening(false);
    setInterimSpeech('');
  };

  const toggleDictation = () => {
    if (listening) {
      stopDictation();
      return;
    }

    setMicError(null);
    const win = window as unknown as {
      SpeechRecognition?: BrowserSpeechCtor;
      webkitSpeechRecognition?: BrowserSpeechCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setMicError('Voice dictation is not supported in this browser — type or paste your plan below.');
      return;
    }

    userManuallyEditedDraftRef.current = false;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';

    rec.onresult = (event) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalChunk += `${piece} `;
        } else {
          interimChunk += piece;
        }
      }
      if (finalChunk.trim()) {
        setRawText((prev) =>
          prev.trim() ? `${prev.trim()} ${finalChunk.trim()}` : finalChunk.trim()
        );
      }
      setInterimSpeech(interimChunk.trim());
    };

    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setMicError('Microphone permission denied. Allow mic access in your browser or type your tasks below.');
      } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
        setMicError(`Dictation stopped (${event.error}).`);
      }
      setListening(false);
      setInterimSpeech('');
    };

    rec.onend = () => {
      setListening(false);
      setInterimSpeech('');
      recognitionRef.current = null;
    };

    try {
      rec.start();
      recognitionRef.current = rec;
      setListening(true);
    } catch {
      setMicError('Could not start microphone.');
      setListening(false);
    }
  };

  const handleAiBoost = async () => {
    const combined = `${rawText} ${interimSpeech}`.trim();
    if (!combined) return;
    stopDictation();
    setAiError(null);
    setAiLoading(true);
    try {
      const { result, error } = await parseWithAIBoost(combined, settings);
      if (error) {
        setAiError(error);
      } else if (result) {
        userManuallyEditedDraftRef.current = true;
        setParsed(result);
      }
    } finally {
      setAiLoading(false);
    }
  };

  const updateDraftScheduleName = (name: string) => {
    if (!parsed) return;
    userManuallyEditedDraftRef.current = true;
    setParsed({
      ...parsed,
      schedule: { ...parsed.schedule, name },
    });
  };

  const updateDraftBlock = (blockId: string, patch: Partial<TimerBlock>) => {
    if (!parsed) return;
    userManuallyEditedDraftRef.current = true;
    setParsed({
      ...parsed,
      schedule: {
        ...parsed.schedule,
        blocks: parsed.schedule.blocks.map((b) =>
          b.id === blockId ? { ...b, ...patch } : b
        ),
      },
    });
  };

  const removeDraftBlock = (blockId: string) => {
    if (!parsed || parsed.schedule.blocks.length <= 1) return;
    userManuallyEditedDraftRef.current = true;
    setParsed({
      ...parsed,
      schedule: {
        ...parsed.schedule,
        blocks: parsed.schedule.blocks.filter((b) => b.id !== blockId),
      },
    });
  };

  const totalSec = parsed ? getScheduleTotalSeconds(parsed.schedule.blocks) : 0;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Capture Schedule"
    >
      <div className="modal-card card modal-wide quick-capture-modal">
        <div className="modal-header">
          <div>
            <span className="active-pill">Speak or Type</span>
            <h2>Quick Capture Schedule</h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => {
              stopDictation();
              onClose();
            }}
          >
            <X size={18} />
          </button>
        </div>

        <p className="muted-text small">
          Speak or type your tasks and time frames naturally (durations, clock ranges like <em>2:00 to 2:45</em>, or an overall window like <em>next 2 hours</em>). progressy structures it live.
        </p>

        {/* Speak + Example Chips Row */}
        <div className="capture-controls-row">
          <button
            type="button"
            className={`btn ${listening ? 'btn-danger-solid' : 'btn-primary'} btn-sm`}
            onClick={toggleDictation}
            disabled={!micSupported}
          >
            {listening ? <MicOff size={15} /> : <Mic size={15} />}
            <span>{listening ? 'Stop Speaking' : 'Tap to Speak'}</span>
          </button>

          <div className="capture-examples">
            <span className="muted-text small">Try:</span>
            {EXAMPLE_PROMPTS.map((ex) => (
              <button
                key={ex.label}
                type="button"
                className="chip-btn"
                onClick={() => {
                  stopDictation();
                  userManuallyEditedDraftRef.current = false;
                  setAiError(null);
                  setRawText(ex.text);
                }}
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>

        {/* Input Box */}
        <div className="capture-input-wrap">
          <textarea
            className={`text-input capture-textarea ${listening ? 'is-recording' : ''}`}
            rows={4}
            value={
              interimSpeech
                ? `${rawText}${rawText ? ' ' : ''}${interimSpeech}`
                : rawText
            }
            onChange={(e) => {
              userManuallyEditedDraftRef.current = false;
              setInterimSpeech('');
              setRawText(e.target.value);
            }}
            placeholder='Example: "I have 2 hours: 15m inbox zero, 45m finish slides, 10 min coffee break, 40m budget review, 10m wrap up"'
          />

          <div className="capture-input-footer">
            <span className="muted-text small">
              {listening ? (
                <span className="recording-indicator">● Listening — speak naturally…</span>
              ) : parsed ? (
                parsed.summaryNote
              ) : (
                'Parsed live as you speak or type'
              )}
            </span>

            <button
              type="button"
              className="btn btn-secondary btn-xs"
              disabled={!rawText.trim() || aiLoading}
              onClick={handleAiBoost}
              title={`Use ${
                settings.aiParseProvider === 'openai'
                  ? `OpenAI (${settings.openaiParseModel})`
                  : `Gemini (${settings.geminiModel})`
              } from Settings to structure messy brain-dumps`}
            >
              <Sparkles size={13} />
              <span>
                {aiLoading
                  ? 'AI Structuring…'
                  : `AI Boost (${
                      settings.aiParseProvider === 'openai'
                        ? settings.openaiParseModel || 'OpenAI'
                        : settings.geminiModel || 'Gemini'
                    })`}
              </span>
            </button>
          </div>
        </div>

        {micError && <div className="error-banner">{micError}</div>}
        {aiError && (
          <div className="guest-limit-bar">
            <span>{aiError}</span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => {
                stopDictation();
                onClose();
                onOpenSettings();
              }}
            >
              Open Settings
            </button>
          </div>
        )}

        {/* Live Structured Preview */}
        {parsed && (
          <div className="capture-preview-box">
            <div className="capture-preview-header">
              <input
                type="text"
                className="text-input capture-title-input"
                value={parsed.schedule.name}
                onChange={(e) => updateDraftScheduleName(e.target.value)}
                aria-label="Generated schedule title"
              />
              <span className="duration-pill">
                {formatHumanDuration(totalSec)} · {parsed.schedule.blocks.length} blocks
              </span>
            </div>

            <div className="proportional-bar compact">
              {parsed.schedule.blocks.map((b) => (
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

            <div className="capture-blocks-list">
              {parsed.schedule.blocks.map((block, idx) => {
                const bColor = COLOR_PALETTE[block.color] || COLOR_PALETTE.indigo;
                return (
                  <div key={block.id} className="capture-block-row">
                    <span
                      className="queue-index"
                      style={{ backgroundColor: bColor.soft, color: bColor.hex }}
                    >
                      {idx + 1}
                    </span>

                    <div className="capture-block-main">
                      <input
                        type="text"
                        className="capture-inline-label"
                        value={block.label}
                        onChange={(e) =>
                          updateDraftBlock(block.id, { label: e.target.value })
                        }
                        aria-label={`Block ${idx + 1} label`}
                      />
                      <span className="muted-text small">
                        {CATEGORY_LABELS[block.category]}
                      </span>
                    </div>

                    <div className="capture-dur-stepper">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() =>
                          updateDraftBlock(block.id, {
                            durationSec: Math.max(60, block.durationSec - 300),
                          })
                        }
                        title="-5 minutes"
                        aria-label="Subtract 5 minutes"
                      >
                        <Minus size={13} />
                      </button>
                      <span className="capture-dur-val">
                        {formatHumanDuration(block.durationSec)}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() =>
                          updateDraftBlock(block.id, {
                            durationSec: block.durationSec + 300,
                          })
                        }
                        title="+5 minutes"
                        aria-label="Add 5 minutes"
                      >
                        <Plus size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-xs"
                        disabled={parsed.schedule.blocks.length <= 1}
                        onClick={() => removeDraftBlock(block.id)}
                        title="Remove block"
                        aria-label="Remove block"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="modal-footer capture-footer">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={!parsed}
            onClick={() => {
              if (!parsed) return;
              stopDictation();
              onOpenInEditor(parsed.schedule);
            }}
          >
            <Edit3 size={14} />
            <span>Full Editor</span>
          </button>

          <div className="capture-footer-right">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!parsed}
              onClick={() => {
                if (!parsed) return;
                stopDictation();
                onSave(parsed.schedule, false);
              }}
            >
              <Save size={14} />
              <span>Save</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!parsed}
              onClick={() => {
                if (!parsed) return;
                stopDictation();
                onSave(parsed.schedule, true);
              }}
            >
              {parsed?.source === 'ai' ? <Wand2 size={14} /> : <Play size={14} />}
              <span>Save & Load Timer</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
