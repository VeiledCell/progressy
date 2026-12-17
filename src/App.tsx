import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  ListChecks,
  LogIn,
  Moon,
  Pause,
  Play,
  Settings,
  Share2,
  Sun,
  Timer,
} from 'lucide-react';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthModal } from './components/AuthModal';
import { RunnerView } from './components/RunnerView';
import { SchedulesView } from './components/SchedulesView';
import { SettingsModal } from './components/SettingsModal';
import { SharedImportModal, ShareView } from './components/ShareView';
import { useScheduleRunner } from './hooks/useScheduleRunner';
import {
  AppSettings,
  NavTab,
  Recommendation,
  RunRecord,
  Schedule,
  SharedPayload,
  UserSession,
} from './types';
import { applyRecommendationToSchedule } from './utils/analytics';
import {
  createGuestSession,
  GUEST_LIMITS,
  hasCompletedAuthChoice,
  loadSession,
  signOutToGuest,
} from './utils/auth';
import { createId, formatClock } from './utils/format';
import {
  loadActiveScheduleId,
  loadRuns,
  loadSchedules,
  loadSettings,
  migrateGuestDataToUser,
  parseShareLinkFromHash,
  saveActiveScheduleId,
  saveRuns,
  saveSchedules,
  saveSettings,
} from './utils/storage';

export const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<UserSession>(
    () => loadSession() || createGuestSession()
  );
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(
    () => !hasCompletedAuthChoice()
  );
  const [authReason, setAuthReason] = useState<string | null>(null);

  const userId = currentUser.id;
  const isGuest = currentUser.provider === 'guest';

  const [schedules, setSchedules] = useState<Schedule[]>(() =>
    loadSchedules(userId)
  );
  const [runs, setRuns] = useState<RunRecord[]>(() => loadRuns(userId));
  const [settings, setSettings] = useState<AppSettings>(() =>
    loadSettings(userId)
  );
  const [activeScheduleId, setActiveScheduleId] = useState<string>(() => {
    const initialSchedules = loadSchedules(userId);
    const savedId = loadActiveScheduleId(initialSchedules[0]?.id ?? '', userId);
    return initialSchedules.some((s) => s.id === savedId)
      ? savedId
      : initialSchedules[0]?.id ?? '';
  });

  const [tab, setTab] = useState<NavTab>('runner');
  const [editingSchedule, setEditingSchedule] = useState<Schedule | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sharedPayload, setSharedPayload] = useState<SharedPayload | null>(null);
  const [shareRunId, setShareRunId] = useState<string | null>(null);
  const [shareScheduleId, setShareScheduleId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const openLoginGate = useCallback((reason?: string) => {
    setAuthReason(reason || null);
    setAuthModalOpen(true);
  }, []);

  // Reload user-scoped data when switching accounts
  const loadDataForUser = useCallback((session: UserSession) => {
    const uid = session.id;
    const loadedSchedules = loadSchedules(uid);
    const loadedRuns = loadRuns(uid);
    const loadedSettings = loadSettings(uid);
    if (session.provider !== 'guest' && session.name) {
      loadedSettings.defaultDisplayName = session.name;
    }
    const savedActive = loadActiveScheduleId(loadedSchedules[0]?.id ?? '', uid);
    setSchedules(loadedSchedules);
    setRuns(loadedRuns);
    setSettings(loadedSettings);
    setActiveScheduleId(
      loadedSchedules.some((s) => s.id === savedActive)
        ? savedActive
        : loadedSchedules[0]?.id ?? ''
    );
    setEditingSchedule(null);
  }, []);

  const handleAuthenticated = useCallback(
    (session: UserSession, importGuest = false) => {
      if (importGuest && session.provider !== 'guest') {
        migrateGuestDataToUser(session.id);
      }
      setCurrentUser(session);
      loadDataForUser(session);
      setAuthModalOpen(false);
      setAuthReason(null);
      if (session.provider === 'guest') {
        showToast('Using progressy in Limited Guest Mode');
      } else {
        showToast(`Signed in as ${session.name}`);
      }
    },
    [loadDataForUser, showToast]
  );

  const handleSignOut = useCallback(() => {
    const guest = signOutToGuest();
    setCurrentUser(guest);
    loadDataForUser(guest);
    showToast('Signed out — switched to Limited Guest Mode');
  }, [loadDataForUser, showToast]);

  // Persist user-scoped changes
  useEffect(() => {
    saveSchedules(schedules, userId);
  }, [schedules, userId]);

  useEffect(() => {
    saveRuns(runs, userId);
  }, [runs, userId]);

  useEffect(() => {
    saveSettings(settings, userId);
    document.documentElement.setAttribute('data-theme', settings.theme);
  }, [settings, userId]);

  useEffect(() => {
    if (activeScheduleId) saveActiveScheduleId(activeScheduleId, userId);
  }, [activeScheduleId, userId]);

  // Check URL hash for shared progress/schedule links
  useEffect(() => {
    const checkHash = () => {
      const parsed = parseShareLinkFromHash(window.location.hash);
      if (parsed) setSharedPayload(parsed);
    };
    checkHash();
    window.addEventListener('hashchange', checkHash);
    return () => window.removeEventListener('hashchange', checkHash);
  }, []);

  const activeSchedule = useMemo(() => {
    return schedules.find((s) => s.id === activeScheduleId) || schedules[0];
  }, [schedules, activeScheduleId]);

  const handleRunComplete = useCallback(
    (record: RunRecord) => {
      setRuns((prev) => {
        const next = [record, ...prev];
        return isGuest ? next.slice(0, GUEST_LIMITS.maxRuns) : next;
      });
      showToast(`Session logged! Adherence score: ${record.adherenceScore}%`);
    },
    [isGuest, showToast]
  );

  const { state: runnerState, actions: runnerActions } = useScheduleRunner(
    activeSchedule,
    settings,
    handleRunComplete
  );

  // Update browser tab title with live countdown when running
  useEffect(() => {
    if (runnerState.status === 'prompting' && runnerState.voicePrompt) {
      document.title = `🎙️ Voice Prompt (${Math.ceil(
        runnerState.voicePrompt.secondsLeft
      )}s) · progressy`;
    } else if (runnerState.status === 'running' || runnerState.status === 'paused') {
      const block = activeSchedule.blocks[runnerState.currentIndex];
      const prefix = runnerState.status === 'paused' ? '⏸ ' : '▶ ';
      document.title = `${prefix}${formatClock(runnerState.remainingSec)} · ${
        block?.label || 'progressy'
      }`;
    } else {
      document.title = 'progressy — Alarmed Time Structurer';
    }
  }, [
    runnerState.status,
    runnerState.remainingSec,
    runnerState.currentIndex,
    runnerState.voicePrompt,
    activeSchedule,
  ]);

  // Keyboard shortcut: Space to Play/Pause on Runner view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (tab !== 'runner' || settingsOpen || sharedPayload || authModalOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        runnerActions.togglePlayPause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, settingsOpen, sharedPayload, authModalOpen, runnerActions]);

  const updateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleSaveSchedule = (saved: Schedule, makeActive = false) => {
    setSchedules((prev) => {
      const exists = prev.some((s) => s.id === saved.id);
      if (exists) {
        return prev.map((s) => (s.id === saved.id ? saved : s));
      }
      return [saved, ...prev];
    });
    if (makeActive) {
      setActiveScheduleId(saved.id);
      setTab('runner');
    }
    showToast(`Saved "${saved.name}"`);
  };

  const handleDuplicateSchedule = (source: Schedule) => {
    if (isGuest && schedules.length >= GUEST_LIMITS.maxSchedules) {
      openLoginGate(
        `Limited Guest Mode allows up to ${GUEST_LIMITS.maxSchedules} schedules. Sign in to duplicate & save unlimited schedules!`
      );
      return;
    }
    const now = Date.now();
    const copy: Schedule = {
      ...source,
      id: createId('sched'),
      name: `${source.name} (Copy)`,
      createdAt: now,
      updatedAt: now,
      blocks: source.blocks.map((b) => ({ ...b, id: createId('b') })),
    };
    setSchedules((prev) => [copy, ...prev]);
    showToast(`Duplicated "${source.name}"`);
  };

  const handleDeleteSchedule = (id: string) => {
    if (schedules.length <= 1) return;
    const target = schedules.find((s) => s.id === id);
    const remaining = schedules.filter((s) => s.id !== id);
    setSchedules(remaining);
    if (activeScheduleId === id && remaining[0]) {
      setActiveScheduleId(remaining[0].id);
    }
    if (target) showToast(`Deleted "${target.name}"`);
  };

  const handleLoadAndRun = (id: string) => {
    setActiveScheduleId(id);
    setTab('runner');
  };

  const handleImportSchedules = (imported: Schedule[]) => {
    if (isGuest && schedules.length + imported.length > GUEST_LIMITS.maxSchedules) {
      openLoginGate(
        `Limited Guest Mode allows up to ${GUEST_LIMITS.maxSchedules} schedules. Sign in to import more schedules!`
      );
      return;
    }
    const stamped = imported.map((s) => ({
      ...s,
      id: createId('sched'),
      updatedAt: Date.now(),
      blocks: s.blocks.map((b) => ({ ...b, id: createId('b') })),
    }));
    setSchedules((prev) => [...stamped, ...prev]);
    showToast(`Imported ${stamped.length} schedule(s)`);
  };

  const handleApplyRecommendation = (rec: Recommendation) => {
    if (!rec.scheduleId) return;
    setSchedules((prev) =>
      prev.map((s) =>
        s.id === rec.scheduleId ? applyRecommendationToSchedule(s, rec) : s
      )
    );
    showToast(`Applied recommendation: ${rec.actionLabel || rec.title}`);
  };

  const handleImportSharedPayload = (sched: Schedule, runNow: boolean) => {
    if (isGuest && schedules.length >= GUEST_LIMITS.maxSchedules) {
      setSharedPayload(null);
      openLoginGate('Sign in to import shared friend schedules beyond the guest limit.');
      return;
    }
    const imported: Schedule = {
      ...sched,
      id: createId('sched'),
      name: sched.name.includes('(Shared)') ? sched.name : `${sched.name} (Shared)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      blocks: sched.blocks.map((b) => ({ ...b, id: createId('b') })),
    };
    setSchedules((prev) => [imported, ...prev]);
    setSharedPayload(null);
    window.history.replaceState(null, '', window.location.pathname);
    if (runNow) {
      setActiveScheduleId(imported.id);
      setTab('runner');
    } else {
      setTab('schedules');
    }
    showToast(`Imported "${imported.name}"`);
  };

  const currentRunningBlock = activeSchedule.blocks[runnerState.currentIndex];
  const showFloatingBar =
    tab !== 'runner' &&
    (runnerState.status === 'running' ||
      runnerState.status === 'paused' ||
      runnerState.status === 'prompting');

  const navItems: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'runner', label: 'Timer', icon: <Timer size={18} /> },
    { id: 'schedules', label: 'Schedules', icon: <ListChecks size={18} /> },
    { id: 'analytics', label: 'Stats', icon: <BarChart3 size={18} /> },
    { id: 'share', label: 'Share', icon: <Share2 size={18} /> },
  ];

  return (
    <div className="app-shell">
      {/* Top Navigation Header */}
      <header className="app-header">
        <div className="header-inner">
          <div className="brand-lockup" onClick={() => setTab('runner')}>
            <div className="brand-mark">
              <Timer size={18} />
            </div>
            <div>
              <span className="brand-name">progressy</span>
              <span className="brand-sub">Alarmed Time Structurer</span>
            </div>
          </div>

          {/* Desktop Navigation Tabs */}
          <nav className="desktop-nav" aria-label="Main navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-pill ${tab === item.id ? 'is-active' : ''}`}
                onClick={() => {
                  setTab(item.id);
                  if (item.id !== 'schedules') setEditingSchedule(null);
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className={`account-pill ${isGuest ? 'is-guest' : 'is-signed-in'}`}
              onClick={() => openLoginGate()}
              title={isGuest ? 'Sign in with Google or progressy account' : 'Manage account'}
            >
              {isGuest ? (
                <>
                  <LogIn size={14} />
                  <span>Guest · Sign In</span>
                </>
              ) : (
                <>
                  <span className="avatar-mini">
                    {currentUser.avatarUrl ? (
                      <img src={currentUser.avatarUrl} alt={currentUser.name} />
                    ) : (
                      currentUser.name.slice(0, 1).toUpperCase()
                    )}
                  </span>
                  <span className="account-name-text">{currentUser.name}</span>
                </>
              )}
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-icon-sq"
              onClick={() =>
                updateSettings({
                  theme: settings.theme === 'dark' ? 'light' : 'dark',
                })
              }
              title="Toggle light/dark theme"
              aria-label="Toggle theme"
            >
              {settings.theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon-sq"
              onClick={() => setSettingsOpen(true)}
              title="Voice, Prompting & App Settings"
              aria-label="Open settings"
            >
              <Settings size={17} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="app-main">
        {tab === 'runner' && (
          <RunnerView
            schedules={schedules}
            activeSchedule={activeSchedule}
            runnerState={runnerState}
            settings={settings}
            onSelectSchedule={(id) => setActiveScheduleId(id)}
            onEditSchedule={(sched) => {
              setEditingSchedule(sched);
              setTab('schedules');
            }}
            onToggleMute={() =>
              updateSettings({ masterMute: !settings.masterMute })
            }
            onToggleVoicePrompt={() =>
              updateSettings({ voicePromptEnabled: !settings.voicePromptEnabled })
            }
            onOpenSettings={() => setSettingsOpen(true)}
            onNavigate={setTab}
            onShareLatestRun={() => {
              setShareRunId(runnerState.completedRun?.id || runs[0]?.id || null);
              setShareScheduleId(null);
              setTab('share');
            }}
            actions={runnerActions}
          />
        )}

        {tab === 'schedules' && (
          <SchedulesView
            schedules={schedules}
            activeScheduleId={activeSchedule.id}
            editingSchedule={editingSchedule}
            settings={settings}
            isGuest={isGuest}
            onRequireLogin={openLoginGate}
            onStartEditing={setEditingSchedule}
            onSaveSchedule={handleSaveSchedule}
            onDuplicateSchedule={handleDuplicateSchedule}
            onDeleteSchedule={handleDeleteSchedule}
            onLoadAndRun={handleLoadAndRun}
            onShareSchedule={(sched) => {
              setShareScheduleId(sched.id);
              setShareRunId(null);
              setTab('share');
            }}
            onImportSchedules={handleImportSchedules}
          />
        )}

        {tab === 'analytics' && (
          <AnalyticsView
            schedules={schedules}
            runs={runs}
            isGuest={isGuest}
            onRequireLogin={openLoginGate}
            onApplyRecommendation={handleApplyRecommendation}
            onShareRun={(run) => {
              setShareRunId(run.id);
              setShareScheduleId(null);
              setTab('share');
            }}
            onClearRuns={() => {
              setRuns([]);
              showToast('Run statistics cleared');
            }}
          />
        )}

        {tab === 'share' && (
          <ShareView
            schedules={schedules}
            runs={runs}
            defaultName={
              isGuest ? settings.defaultDisplayName : currentUser.name
            }
            isGuest={isGuest}
            initialRunId={shareRunId}
            initialScheduleId={shareScheduleId}
            onUpdateDefaultName={(name) =>
              updateSettings({ defaultDisplayName: name })
            }
            onRequireLogin={openLoginGate}
          />
        )}
      </main>

      {/* Floating Mini-Timer Bar when away from Runner tab */}
      {showFloatingBar && currentRunningBlock && (
        <div className="floating-mini-bar">
          <button
            type="button"
            className="floating-info"
            onClick={() => setTab('runner')}
          >
            <span
              className={`status-dot ${
                runnerState.status === 'running'
                  ? 'dot-running'
                  : runnerState.status === 'prompting'
                    ? 'dot-prompting'
                    : 'dot-paused'
              }`}
            />
            <span className="floating-label">
              {runnerState.status === 'prompting'
                ? 'Voice Prompt Active'
                : currentRunningBlock.label}
            </span>
            <strong className="floating-time">
              {runnerState.status === 'prompting' && runnerState.voicePrompt
                ? `${Math.ceil(runnerState.voicePrompt.secondsLeft)}s`
                : formatClock(runnerState.remainingSec)}
            </strong>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-xs"
            onClick={runnerActions.togglePlayPause}
          >
            {runnerState.status === 'running' ? (
              <Pause size={14} />
            ) : (
              <Play size={14} />
            )}
          </button>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`mobile-nav-btn ${tab === item.id ? 'is-active' : ''}`}
            onClick={() => {
              setTab(item.id);
              if (item.id !== 'schedules') setEditingSchedule(null);
            }}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {/* Modals & Toast */}
      {authModalOpen && (
        <AuthModal
          currentUser={currentUser}
          reasonMessage={authReason}
          onAuthenticated={handleAuthenticated}
          onSignOut={handleSignOut}
          onClose={() => {
            setAuthModalOpen(false);
            setAuthReason(null);
          }}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          isGuest={isGuest}
          onChange={updateSettings}
          onRequireLogin={(reason) => {
            setSettingsOpen(false);
            openLoginGate(reason);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {sharedPayload && (
        <SharedImportModal
          payload={sharedPayload}
          onImport={handleImportSharedPayload}
          onClose={() => {
            setSharedPayload(null);
            window.history.replaceState(null, '', window.location.pathname);
          }}
        />
      )}

      {toast && (
        <div className="global-toast" role="status" aria-live="polite">
          <Check size={15} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
};

export default App;
