import React, { useEffect, useState } from 'react';
import {
  Bell,
  Lock,
  Mic,
  Moon,
  Sparkles,
  Sun,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { AIParseProvider, AppSettings, VoiceEngine, VoicePresetId } from '../types';
import {
  ELEVENLABS_VOICES,
  getRankedVoices,
  OPENAI_VOICES,
  RankedVoice,
  requestNotificationPermission,
  speakAnnouncement,
  VOICE_PRESETS,
} from '../utils/audio';
import { formatHumanDuration } from '../utils/format';
import { GEMINI_PARSE_MODELS, OPENAI_PARSE_MODELS } from '../utils/naturalParser';
import { isVoiceRecognitionSupported } from '../utils/voicePrompt';

interface SettingsModalProps {
  settings: AppSettings;
  isGuest: boolean;
  onChange: (patch: Partial<AppSettings>) => void;
  onRequireLogin: (reason: string) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  isGuest,
  onChange,
  onRequireLogin,
  onClose,
}) => {
  const [rankedVoices, setRankedVoices] = useState<RankedVoice[]>([]);
  const [showLegacyVoices, setShowLegacyVoices] = useState(false);
  const [testingVoice, setTestingVoice] = useState(false);
  const [notifStatus, setNotifStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const micSupported = isVoiceRecognitionSupported();

  useEffect(() => {
    const load = () => setRankedVoices(getRankedVoices());
    load();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = load;
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, []);

  const naturalVoices = rankedVoices.filter((v) => v.tier !== 'standard');
  const visibleVoices =
    showLegacyVoices || naturalVoices.length === 0 ? rankedVoices : naturalVoices;

  const handleSelectEngine = (engine: VoiceEngine) => {
    if (isGuest && engine !== 'natural_browser') {
      onRequireLogin(
        'Sign in with Google or a progressy account to connect Studio Neural AI voices (OpenAI / ElevenLabs).'
      );
      return;
    }
    onChange({ voiceEngine: engine });
  };

  const handleSelectPreset = (presetId: VoicePresetId) => {
    const meta = VOICE_PRESETS.find((p) => p.id === presetId);
    if (!meta) return;
    onChange({
      voicePreset: presetId,
      speechRate: meta.rate,
      speechPitch: meta.pitch,
    });
  };

  const handleTestVoice = async () => {
    setTestingVoice(true);
    try {
      await speakAnnouncement(
        'Deep Focus Sprint 1 is up. Next is Active Reset Break. Say okay to continue, or say hold on for 5 more minutes.',
        { ...settings, masterMute: false }
      );
    } finally {
      setTestingVoice(false);
    }
  };

  const handleToggleNotif = async () => {
    if (settings.notificationsEnabled) {
      onChange({ notificationsEnabled: false });
      return;
    }
    const perm = await requestNotificationPermission();
    setNotifStatus(perm);
    if (perm === 'granted') {
      onChange({ notificationsEnabled: true });
    }
  };

  const delayMinutes = Math.max(1, Math.round(settings.voicePromptDelaySec / 60));

  const isCustomGeminiModel = !GEMINI_PARSE_MODELS.some(
    (m) => m.id === settings.geminiModel
  );
  const isCustomOpenAIModel = !OPENAI_PARSE_MODELS.some(
    (m) => m.id === settings.openaiParseModel
  );
  const [customModelMode, setCustomModelMode] = useState(
    settings.aiParseProvider === 'gemini' ? isCustomGeminiModel : isCustomOpenAIModel
  );

  const handleSelectAiProvider = (provider: AIParseProvider) => {
    onChange({ aiParseProvider: provider });
    setCustomModelMode(
      provider === 'gemini' ? isCustomGeminiModel : isCustomOpenAIModel
    );
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Settings">
      <div className="modal-card card modal-wide">
        <div className="modal-header">
          <h2>Voice, Prompting & App Settings</h2>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="settings-list">
          {/* Voice Prompting Upon Ring */}
          <div className="settings-section-box">
            <div className="settings-section-title">
              <Mic size={16} className="accent-cyan" />
              <strong>Voice Prompting Upon Ring</strong>
            </div>
            <p className="muted-text small">
              When a timer rings, progressy prompts you and listens for{' '}
              <strong>{settings.voicePromptWindowSec}s</strong>. Say{' '}
              <strong>“OK”</strong> (or stay silent) to advance, or say{' '}
              <strong>“Not yet”</strong> / <strong>“Hold on”</strong> to delay by{' '}
              <strong>{formatHumanDuration(settings.voicePromptDelaySec)}</strong>.
            </p>

            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={settings.voicePromptEnabled}
                onChange={(e) => onChange({ voicePromptEnabled: e.target.checked })}
              />
              <span>Enable voice prompting upon ring</span>
            </label>

            {!micSupported && (
              <p className="muted-text small">
                Note: This browser doesn’t support Speech Recognition; tap buttons & the 10s auto-proceed timer will still work.
              </p>
            )}

            <div className="details-grid">
              <div className="form-group">
                <label htmlFor="delay-min-input">
                  Delay on “Hold on” / “Not yet”
                </label>
                <div className="duration-inputs-row">
                  <div className="hms-field">
                    <input
                      id="delay-min-input"
                      type="number"
                      min={1}
                      max={60}
                      className="text-input mono-input"
                      value={delayMinutes}
                      onChange={(e) =>
                        onChange({
                          voicePromptDelaySec:
                            Math.max(1, Number(e.target.value) || 5) * 60,
                        })
                      }
                    />
                    <span>min</span>
                  </div>
                  <div className="quick-dur-chips">
                    {[1, 2, 5, 10, 15].map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`chip-btn ${delayMinutes === m ? 'is-selected' : ''}`}
                        onClick={() => onChange({ voicePromptDelaySec: m * 60 })}
                      >
                        {m}m
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="prompt-window-select">Auto-Proceed Wait Window</label>
                <select
                  id="prompt-window-select"
                  className="select-input"
                  value={settings.voicePromptWindowSec}
                  onChange={(e) =>
                    onChange({ voicePromptWindowSec: Number(e.target.value) })
                  }
                >
                  <option value={5}>5 seconds</option>
                  <option value={10}>10 seconds (Default)</option>
                  <option value={15}>15 seconds</option>
                  <option value={20}>20 seconds</option>
                </select>
              </div>
            </div>
          </div>

          {/* Non-Robotic Voice Options */}
          <div className="settings-section-box">
            <div className="settings-section-title">
              <Sparkles size={16} className="accent-indigo" />
              <strong>Natural Non-Robotic Voices</strong>
            </div>

            <div className="voice-engine-tabs">
              <button
                type="button"
                className={settings.voiceEngine === 'natural_browser' ? 'is-active' : ''}
                onClick={() => handleSelectEngine('natural_browser')}
              >
                Natural Neural (Free)
              </button>
              <button
                type="button"
                className={settings.voiceEngine === 'openai' ? 'is-active' : ''}
                onClick={() => handleSelectEngine('openai')}
              >
                {isGuest && <Lock size={12} />} OpenAI Studio AI
              </button>
              <button
                type="button"
                className={settings.voiceEngine === 'elevenlabs' ? 'is-active' : ''}
                onClick={() => handleSelectEngine('elevenlabs')}
              >
                {isGuest && <Lock size={12} />} ElevenLabs AI
              </button>
            </div>

            {settings.voiceEngine === 'natural_browser' && (
              <>
                <div className="form-group">
                  <label>Natural Voice Persona</label>
                  <div className="persona-grid">
                    {VOICE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`persona-card ${
                          settings.voicePreset === preset.id ? 'is-selected' : ''
                        }`}
                        onClick={() => handleSelectPreset(preset.id)}
                      >
                        <strong>{preset.label}</strong>
                        <span>{preset.description}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="voice-select">
                    Selected Neural / Enhanced Voice
                  </label>
                  <div className="ringtone-row">
                    <select
                      id="voice-select"
                      className="select-input"
                      value={settings.speechVoiceURI}
                      onChange={(e) => onChange({ speechVoiceURI: e.target.value })}
                    >
                      <option value="">
                        Auto-Best Natural Voice (Skips Robotic Voices)
                      </option>
                      {visibleVoices.map((rv) => (
                        <option key={rv.voice.voiceURI} value={rv.voice.voiceURI}>
                          [{rv.badge}] {rv.voice.name} ({rv.voice.lang})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={testingVoice}
                      onClick={handleTestVoice}
                    >
                      <Volume2 size={14} />
                      <span>{testingVoice ? 'Playing…' : 'Preview'}</span>
                    </button>
                  </div>
                  {naturalVoices.length > 0 && (
                    <label className="checkbox-label small-check">
                      <input
                        type="checkbox"
                        checked={showLegacyVoices}
                        onChange={(e) => setShowLegacyVoices(e.target.checked)}
                      />
                      <span>Show older legacy system voices too</span>
                    </label>
                  )}
                </div>

                <div className="details-grid">
                  <div className="form-group">
                    <label htmlFor="speech-rate">
                      Cadence Speed: <strong>{settings.speechRate.toFixed(2)}×</strong>
                    </label>
                    <input
                      id="speech-rate"
                      type="range"
                      min={0.75}
                      max={1.3}
                      step={0.02}
                      value={settings.speechRate}
                      onChange={(e) =>
                        onChange({ speechRate: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="speech-pitch">
                      Voice Warmth / Pitch:{' '}
                      <strong>{settings.speechPitch.toFixed(2)}</strong>
                    </label>
                    <input
                      id="speech-pitch"
                      type="range"
                      min={0.85}
                      max={1.15}
                      step={0.02}
                      value={settings.speechPitch}
                      onChange={(e) =>
                        onChange({ speechPitch: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>
              </>
            )}

            {settings.voiceEngine === 'openai' && (
              <div className="studio-voice-box">
                <p className="muted-text small">
                  Uses OpenAI <code>gpt-4o-mini-tts</code> for lifelike human speech. Your key stays strictly in your browser’s local storage; falls back to Natural Browser voice if blank or offline.
                </p>
                <div className="form-group">
                  <label htmlFor="openai-voice">Studio Voice</label>
                  <div className="ringtone-row">
                    <select
                      id="openai-voice"
                      className="select-input"
                      value={settings.openaiVoice}
                      onChange={(e) => onChange({ openaiVoice: e.target.value })}
                    >
                      {OPENAI_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={testingVoice}
                      onClick={handleTestVoice}
                    >
                      <Volume2 size={14} />
                      <span>Preview</span>
                    </button>
                  </div>
                </div>
                <div className="form-group">
                  <label htmlFor="openai-key">OpenAI API Key (optional)</label>
                  <input
                    id="openai-key"
                    type="password"
                    className="text-input"
                    value={settings.openaiApiKey}
                    onChange={(e) => onChange({ openaiApiKey: e.target.value })}
                    placeholder="sk-..."
                  />
                </div>
              </div>
            )}

            {settings.voiceEngine === 'elevenlabs' && (
              <div className="studio-voice-box">
                <p className="muted-text small">
                  Uses ElevenLabs Turbo v2.5 for ultra-human narration. Your key stays strictly in your browser’s local storage; falls back to Natural Browser voice if blank or offline.
                </p>
                <div className="form-group">
                  <label htmlFor="el-voice">ElevenLabs Voice</label>
                  <div className="ringtone-row">
                    <select
                      id="el-voice"
                      className="select-input"
                      value={settings.elevenlabsVoiceId}
                      onChange={(e) =>
                        onChange({ elevenlabsVoiceId: e.target.value })
                      }
                    >
                      {ELEVENLABS_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={testingVoice}
                      onClick={handleTestVoice}
                    >
                      <Volume2 size={14} />
                      <span>Preview</span>
                    </button>
                  </div>
                </div>
                <div className="form-group">
                  <label htmlFor="el-key">ElevenLabs API Key (optional)</label>
                  <input
                    id="el-key"
                    type="password"
                    className="text-input"
                    value={settings.elevenlabsApiKey}
                    onChange={(e) =>
                      onChange({ elevenlabsApiKey: e.target.value })
                    }
                    placeholder="sk_..."
                  />
                </div>
              </div>
            )}
          </div>

          {/* AI Boost Parse (Quick Capture) */}
          <div className="settings-section-box">
            <div className="settings-section-title">
              <Wand2 size={16} className="accent-cyan" />
              <strong>AI Boost Parse (Quick Capture)</strong>
            </div>
            <p className="muted-text small">
              Choose which AI provider &amp; model powers the <strong>AI Boost Parse</strong> button when structuring messy spoken or typed brain-dumps. Your Gemini key &amp; model choice save to your account when signed in.
            </p>

            <div className="segmented-tabs">
              <button
                type="button"
                className={settings.aiParseProvider === 'gemini' ? 'is-active' : ''}
                onClick={() => handleSelectAiProvider('gemini')}
              >
                Google Gemini
              </button>
              <button
                type="button"
                className={settings.aiParseProvider === 'openai' ? 'is-active' : ''}
                onClick={() => handleSelectAiProvider('openai')}
              >
                OpenAI
              </button>
            </div>

            {settings.aiParseProvider === 'gemini' ? (
              <div className="studio-voice-box">
                <div className="form-group">
                  <label htmlFor="gemini-model-select">Gemini Model</label>
                  <select
                    id="gemini-model-select"
                    className="select-input"
                    value={customModelMode ? '__custom__' : settings.geminiModel}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setCustomModelMode(true);
                      } else {
                        setCustomModelMode(false);
                        onChange({ geminiModel: e.target.value });
                      }
                    }}
                  >
                    {GEMINI_PARSE_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                    <option value="__custom__">Custom Gemini model ID…</option>
                  </select>
                </div>

                {customModelMode && (
                  <div className="form-group">
                    <label htmlFor="gemini-custom-model">Custom Gemini Model ID</label>
                    <input
                      id="gemini-custom-model"
                      type="text"
                      className="text-input"
                      value={settings.geminiModel}
                      onChange={(e) => onChange({ geminiModel: e.target.value })}
                      placeholder="e.g. gemini-2.5-flash"
                    />
                  </div>
                )}

                <div className="form-group">
                  <label htmlFor="gemini-api-key">
                    Gemini API Key{' '}
                    <span className="muted-inline">
                      ({isGuest ? 'local only in Guest Mode' : 'saved & synced to your account'})
                    </span>
                  </label>
                  <input
                    id="gemini-api-key"
                    type="password"
                    className="text-input"
                    value={settings.geminiApiKey}
                    onChange={(e) => onChange({ geminiApiKey: e.target.value })}
                    placeholder="AIza..."
                  />
                </div>
              </div>
            ) : (
              <div className="studio-voice-box">
                <div className="form-group">
                  <label htmlFor="openai-parse-model-select">OpenAI Model</label>
                  <select
                    id="openai-parse-model-select"
                    className="select-input"
                    value={customModelMode ? '__custom__' : settings.openaiParseModel}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setCustomModelMode(true);
                      } else {
                        setCustomModelMode(false);
                        onChange({ openaiParseModel: e.target.value });
                      }
                    }}
                  >
                    {OPENAI_PARSE_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                    <option value="__custom__">Custom OpenAI model ID…</option>
                  </select>
                </div>

                {customModelMode && (
                  <div className="form-group">
                    <label htmlFor="openai-custom-model">Custom OpenAI Model ID</label>
                    <input
                      id="openai-custom-model"
                      type="text"
                      className="text-input"
                      value={settings.openaiParseModel}
                      onChange={(e) =>
                        onChange({ openaiParseModel: e.target.value })
                      }
                      placeholder="e.g. gpt-4o-mini"
                    />
                  </div>
                )}

                <div className="form-group">
                  <label htmlFor="openai-parse-key">
                    OpenAI API Key{' '}
                    <span className="muted-inline">
                      (shared with OpenAI Studio Voice)
                    </span>
                  </label>
                  <input
                    id="openai-parse-key"
                    type="password"
                    className="text-input"
                    value={settings.openaiApiKey}
                    onChange={(e) => onChange({ openaiApiKey: e.target.value })}
                    placeholder="sk-..."
                  />
                </div>
              </div>
            )}
          </div>

          {/* General App Settings */}
          <div className="setting-row">
            <div>
              <strong>Appearance</strong>
              <p className="muted-text small">Switch between dark and light themes</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                onChange({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
              }
            >
              {settings.theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              <span>{settings.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
          </div>

          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.keepScreenAwake}
              onChange={(e) => onChange({ keepScreenAwake: e.target.checked })}
            />
            <span>Keep screen awake on mobile while a schedule is running</span>
          </label>

          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={settings.vibrateEnabled}
              onChange={(e) => onChange({ vibrateEnabled: e.target.checked })}
            />
            <span>Vibrate on timer transitions (supported mobile devices)</span>
          </label>

          <div className="setting-row">
            <div>
              <strong>Browser Notifications</strong>
              <p className="muted-text small">
                Alert even when tab is in the background ({notifStatus})
              </p>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${
                settings.notificationsEnabled ? 'btn-primary' : 'btn-secondary'
              }`}
              disabled={notifStatus === 'unsupported' || notifStatus === 'denied'}
              onClick={handleToggleNotif}
            >
              <Bell size={14} />
              <span>{settings.notificationsEnabled ? 'Enabled' : 'Enable'}</span>
            </button>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
