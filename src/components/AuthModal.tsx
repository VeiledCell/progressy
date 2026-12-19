import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  KeyRound,
  Link2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { UserSession } from '../types';
import {
  createGoogleNonce,
  createGuestSession,
  getGoogleClientId,
  getLinkedIdentities,
  GUEST_LIMITS,
  LinkedIdentityInfo,
  saveCachedSession,
  sendPasswordResetEmail,
  signInWithEmail,
  signInWithGoogleIdToken,
  signInWithGoogleOAuth,
  signUpWithEmail,
  updateAccountDisplayName,
  updateAccountPassword,
} from '../utils/auth';

interface AuthModalProps {
  currentUser: UserSession;
  reasonMessage?: string | null;
  recoveryMode?: boolean;
  canDismiss?: boolean;
  onAuthenticated: (session: UserSession) => void;
  onProfileUpdated?: (session: UserSession) => void;
  onRecoveryComplete?: () => void;
  onSignOut: () => void;
  onClose: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: {
            client_id: string;
            nonce?: string;
            callback: (res: { credential: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export const AuthModal: React.FC<AuthModalProps> = ({
  currentUser,
  reasonMessage,
  recoveryMode = false,
  canDismiss = true,
  onAuthenticated,
  onProfileUpdated,
  onRecoveryComplete,
  onSignOut,
  onClose,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Account & Security Management state (for signed-in users & recovery flow)
  const [identities, setIdentities] = useState<LinkedIdentityInfo[]>([]);
  const [loadingIdentities, setLoadingIdentities] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState(currentUser.name);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const googleClientId = getGoogleClientId();

  useEffect(() => {
    setEditDisplayName(currentUser.name);
  }, [currentUser.name]);

  // Fetch linked sign-in identities whenever Account & Security modal is opened while signed in
  useEffect(() => {
    if (currentUser.provider === 'guest' || recoveryMode) return;
    let active = true;
    setLoadingIdentities(true);
    getLinkedIdentities()
      .then((list) => {
        if (active) setIdentities(list);
      })
      .finally(() => {
        if (active) setLoadingIdentities(false);
      });
    return () => {
      active = false;
    };
  }, [currentUser.id, currentUser.provider, recoveryMode]);

  // Render official Google Identity Services button -> Supabase signInWithIdToken
  useEffect(() => {
    if (!googleClientId || currentUser.provider !== 'guest' || recoveryMode || authMode === 'forgot') {
      return;
    }
    let cancelled = false;

    const initGis = async () => {
      if (cancelled || !window.google?.accounts?.id || !googleBtnRef.current) return;
      const { rawNonce, hashedNonce } = await createGoogleNonce();
      if (cancelled || !googleBtnRef.current) return;

      window.google.accounts.id.initialize({
        client_id: googleClientId,
        nonce: hashedNonce,
        callback: async (response) => {
          setError(null);
          setInfoMsg(null);
          setBusy(true);
          try {
            const res = await signInWithGoogleIdToken(response.credential, rawNonce);
            if (res.error) {
              setError(res.error);
            } else if (res.session) {
              onAuthenticated(res.session);
            }
          } finally {
            setBusy(false);
          }
        },
      });

      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_blue',
        size: 'large',
        width: 380,
        text: 'continue_with',
        shape: 'pill',
      });
    };

    if (window.google?.accounts?.id) {
      initGis();
      return () => {
        cancelled = true;
      };
    }

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', initGis, { once: true });
      return () => {
        cancelled = true;
      };
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      initGis();
    };
    document.head.appendChild(script);

    return () => {
      cancelled = true;
    };
  }, [googleClientId, currentUser.provider, recoveryMode, authMode, onAuthenticated]);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      if (authMode === 'forgot') {
        const res = await sendPasswordResetEmail(email);
        if (res.error) {
          setError(res.error);
        } else {
          setInfoMsg(
            `Password reset link sent to ${email
              .trim()
              .toLowerCase()}! Open the email link to set or reset your local password (works for Google-created accounts too).`
          );
        }
      } else if (authMode === 'signup') {
        const result = await signUpWithEmail(name, email, password);
        if (result.error) {
          setError(result.error);
        } else if (result.needsEmailConfirmation) {
          setInfoMsg(
            `Account created for ${email.trim().toLowerCase()}! Check your inbox for the confirmation link, then sign in.`
          );
          setAuthMode('login');
        } else if (result.session) {
          onAuthenticated(result.session);
        }
      } else {
        const result = await signInWithEmail(email, password);
        if (result.error) {
          setError(result.error);
        } else if (result.session) {
          onAuthenticated(result.session);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);

    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await updateAccountPassword(newPassword);
      if (res.error) {
        setError(res.error);
      } else {
        setNewPassword('');
        setConfirmPassword('');
        const refreshed = await getLinkedIdentities();
        setIdentities(refreshed);
        if (res.session && onProfileUpdated) {
          onProfileUpdated(res.session);
        }
        setInfoMsg(
          'Local password saved! You can now sign in with either Google or your email & password.'
        );
        if (recoveryMode && onRecoveryComplete) {
          window.setTimeout(() => {
            onRecoveryComplete();
          }, 1200);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateNameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const res = await updateAccountDisplayName(editDisplayName);
      if (res.error) {
        setError(res.error);
      } else if (res.session) {
        if (onProfileUpdated) onProfileUpdated(res.session);
        setInfoMsg('Display name updated.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleFallbackClick = async () => {
    setError(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const result = await signInWithGoogleOAuth();
      if (result.error) {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGuestContinue = () => {
    const guest = createGuestSession();
    saveCachedSession(guest);
    onAuthenticated(guest);
  };

  // --- MODE 1: PASSWORD RECOVERY LINK LANDING ---
  if (recoveryMode) {
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Set new password">
        <div className="modal-card card auth-modal">
          <div className="modal-header">
            <div>
              <span className="active-pill">Password Recovery</span>
              <h2>Set Your Local Password</h2>
            </div>
            <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
              <X size={18} />
            </button>
          </div>

          <p className="muted-text small">
            Choose a new password for <strong>{currentUser.email || 'your account'}</strong>. Once saved, you can sign in with email &amp; password or with Google (if linked to the same email).
          </p>

          <form className="auth-form" onSubmit={handleSetPasswordSubmit}>
            <div className="form-group">
              <label htmlFor="rec-new-pass">
                <KeyRound size={13} /> New Password
              </label>
              <input
                id="rec-new-pass"
                name="password"
                type="password"
                autoComplete="new-password"
                className="text-input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 6 characters"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="rec-confirm-pass">
                <Lock size={13} /> Confirm New Password
              </label>
              <input
                id="rec-confirm-pass"
                name="confirm-password"
                type="password"
                autoComplete="new-password"
                className="text-input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                required
              />
            </div>

            {error && <div className="error-banner">{error}</div>}
            {infoMsg && (
              <div className="toast-inline">
                <CheckCircle2 size={16} />
                <span>{infoMsg}</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={busy}>
              <ShieldCheck size={16} />
              <span>{busy ? 'Saving Password…' : 'Save New Password'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  // --- MODE 2: SIGNED-IN ACCOUNT & SECURITY MANAGEMENT ---
  if (currentUser.provider !== 'guest') {
    const hasGoogleIdentity =
      identities.some((i) => i.provider === 'google') ||
      currentUser.provider === 'google';
    const hasEmailIdentity = identities.some((i) => i.provider === 'email');

    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Account and Security">
        <div className="modal-card card modal-wide">
          <div className="modal-header">
            <div>
              <span className="active-pill">Account &amp; Security</span>
              <h2>{currentUser.name}</h2>
            </div>
            <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
              <X size={18} />
            </button>
          </div>

          <div className="account-summary-box">
            <div className="account-avatar-lg">
              {currentUser.avatarUrl ? (
                <img src={currentUser.avatarUrl} alt={currentUser.name} />
              ) : (
                currentUser.name.slice(0, 1).toUpperCase()
              )}
            </div>
            <div>
              <strong>{currentUser.name}</strong>
              <p className="muted-text small">{currentUser.email}</p>
              <span className="status-ok small-inline">
                <Cloud size={13} /> Synced across desktop &amp; mobile
              </span>
            </div>
          </div>

          {error && <div className="error-banner">{error}</div>}
          {infoMsg && (
            <div className="toast-inline">
              <CheckCircle2 size={16} />
              <span>{infoMsg}</span>
            </div>
          )}

          {/* Linked Sign-In Methods */}
          <div className="settings-section-box">
            <div className="settings-section-title">
              <Link2 size={16} className="accent-cyan" />
              <strong>Linked Sign-In Methods</strong>
            </div>
            <p className="muted-text small">
              Google and Email/Password logins with the same verified email (
              <strong>{currentUser.email}</strong>) automatically merge into this single account—either method opens the exact same schedules &amp; stats.
            </p>

            <div className="linked-methods-list">
              <div className="linked-method-row">
                <div>
                  <strong>Google Sign-In</strong>
                  <p className="muted-text small">
                    {hasGoogleIdentity
                      ? 'Connected — sign in with 1 tap using Google'
                      : 'Sign in with Google using this same email anytime to link automatically'}
                  </p>
                </div>
                <span
                  className={`method-status-pill ${
                    hasGoogleIdentity ? 'is-connected' : 'is-available'
                  }`}
                >
                  {loadingIdentities
                    ? 'Checking…'
                    : hasGoogleIdentity
                      ? 'Connected'
                      : 'Auto-links'}
                </span>
              </div>

              <div className="linked-method-row">
                <div>
                  <strong>Email &amp; Password</strong>
                  <p className="muted-text small">
                    {hasEmailIdentity
                      ? 'Local password active — sign in with email & password anytime'
                      : 'No local password yet — add one below so you can also log in without Google'}
                  </p>
                </div>
                <span
                  className={`method-status-pill ${
                    hasEmailIdentity ? 'is-connected' : 'is-available'
                  }`}
                >
                  {loadingIdentities
                    ? 'Checking…'
                    : hasEmailIdentity
                      ? 'Active'
                      : 'Not Set'}
                </span>
              </div>
            </div>
          </div>

          {/* Add or Change Local Password */}
          <form className="settings-section-box" onSubmit={handleSetPasswordSubmit}>
            <div className="settings-section-title">
              <KeyRound size={16} className="accent-indigo" />
              <strong>
                {hasEmailIdentity ? 'Change Local Password' : 'Add a Local Password'}
              </strong>
            </div>
            <p className="muted-text small">
              {hasEmailIdentity
                ? 'Update the password used for email & password login on this account.'
                : 'Signed up with Google? Set a local password here so either Google or email/password signs you into this same account.'}
            </p>

            <div className="details-grid">
              <div className="form-group">
                <label htmlFor="acct-new-pass">New Password</label>
                <input
                  id="acct-new-pass"
                  name="new-password"
                  type="password"
                  autoComplete="new-password"
                  className="text-input"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  required
                />
              </div>
              <div className="form-group">
                <label htmlFor="acct-confirm-pass">Confirm Password</label>
                <input
                  id="acct-confirm-pass"
                  name="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  className="text-input"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  required
                />
              </div>
            </div>

            <div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                <ShieldCheck size={14} />
                <span>
                  {busy
                    ? 'Saving…'
                    : hasEmailIdentity
                      ? 'Update Password'
                      : 'Enable Email & Password Login'}
                </span>
              </button>
            </div>
          </form>

          {/* Display Name */}
          <form className="settings-section-box" onSubmit={handleUpdateNameSubmit}>
            <div className="settings-section-title">
              <User size={16} className="accent-emerald" />
              <strong>Profile Display Name</strong>
            </div>
            <div className="ringtone-row">
              <input
                type="text"
                className="text-input"
                value={editDisplayName}
                onChange={(e) => setEditDisplayName(e.target.value)}
                placeholder="Your name"
                required
              />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
                Save Name
              </button>
            </div>
          </form>

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-danger-ghost"
              onClick={() => {
                onSignOut();
                onClose();
              }}
            >
              <LogOut size={15} />
              <span>Sign Out to Guest Mode</span>
            </button>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- MODE 3: SIGNED-OUT LOGIN / SIGN-UP / FORGOT PASSWORD ---
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Sign in to progressy">
      <div className="modal-card card auth-modal">
        <div className="modal-header">
          <div>
            <span className="active-pill">progressy cloud sync</span>
            <h2>
              {authMode === 'forgot'
                ? 'Reset or set a local password'
                : 'Sign in to save & sync'}
            </h2>
          </div>
          {canDismiss && (
            <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
              <X size={18} />
            </button>
          )}
        </div>

        {reasonMessage && authMode !== 'forgot' && (
          <div className="auth-reason-banner">
            <Sparkles size={16} />
            <span>{reasonMessage}</span>
          </div>
        )}

        {infoMsg && (
          <div className="toast-inline">
            <CheckCircle2 size={16} />
            <span>{infoMsg}</span>
          </div>
        )}

        {authMode === 'forgot' ? (
          <form className="auth-form" onSubmit={handleEmailSubmit}>
            <p className="muted-text small">
              Enter your email address and we’ll send you a secure link to reset your password—or add a local password to an account you originally created with Google.
            </p>

            <div className="form-group">
              <label htmlFor="forgot-email">
                <Mail size={13} /> Account Email
              </label>
              <input
                id="forgot-email"
                name="email"
                type="email"
                autoComplete="email"
                className="text-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>

            {error && <div className="error-banner">{error}</div>}

            <button type="submit" className="btn btn-primary" disabled={busy}>
              <KeyRound size={16} />
              <span>{busy ? 'Sending Link…' : 'Send Password Reset Link'}</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setError(null);
                setInfoMsg(null);
                setAuthMode('login');
              }}
            >
              <ArrowLeft size={14} />
              <span>Back to Sign In</span>
            </button>
          </form>
        ) : (
          <>
            <div className="google-auth-section">
              {googleClientId ? (
                <div ref={googleBtnRef} className="gis-btn-slot" />
              ) : (
                <button
                  type="button"
                  className="btn btn-google"
                  disabled={busy}
                  onClick={handleGoogleFallbackClick}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 5.04c1.94 0 3.51.68 4.75 1.81l3.48-3.48C18.17 1.44 15.35 0 12 0 7.31 0 3.25 2.69 1.28 6.6l4.06 3.15C6.3 6.86 8.92 5.04 12 5.04z"
                    />
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.7 2.87c2.16-2 3.72-4.94 3.72-8.69z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.34 14.25A7.2 7.2 0 0 1 4.96 12c0-.78.14-1.54.38-2.25L1.28 6.6A11.97 11.97 0 0 0 0 12c0 1.93.46 3.75 1.28 5.4l4.06-3.15z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.7-2.87c-1.08.72-2.45 1.16-4.23 1.16-3.08 0-5.7-1.82-6.66-4.71l-4.06 3.15C3.25 21.31 7.31 24 12 24z"
                    />
                  </svg>
                  <span>Continue with Google</span>
                </button>
              )}
            </div>

            <div className="auth-divider">
              <span>or sign in with email &amp; password</span>
            </div>

            <div className="segmented-tabs">
              <button
                type="button"
                className={authMode === 'login' ? 'is-active' : ''}
                onClick={() => {
                  setError(null);
                  setAuthMode('login');
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                className={authMode === 'signup' ? 'is-active' : ''}
                onClick={() => {
                  setError(null);
                  setAuthMode('signup');
                }}
              >
                Create Account
              </button>
            </div>

            <form className="auth-form" onSubmit={handleEmailSubmit}>
              {authMode === 'signup' && (
                <div className="form-group">
                  <label htmlFor="auth-name">
                    <User size={13} /> Display Name
                  </label>
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    className="text-input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex"
                    required
                  />
                </div>
              )}

              <div className="form-group">
                <label htmlFor="auth-email">
                  <Mail size={13} /> Email
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  className="text-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </div>

              <div className="form-group">
                <div className="label-row-between">
                  <label htmlFor="auth-pass">
                    <Lock size={13} /> Password
                  </label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        setError(null);
                        setInfoMsg(null);
                        setAuthMode('forgot');
                      }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  id="auth-pass"
                  name="password"
                  type="password"
                  autoComplete={
                    authMode === 'signup' ? 'new-password' : 'current-password'
                  }
                  className="text-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  required
                />
              </div>

              {error && <div className="error-banner">{error}</div>}

              <button type="submit" className="btn btn-primary" disabled={busy}>
                {authMode === 'signup' ? <UserPlus size={16} /> : <LogIn size={16} />}
                <span>
                  {busy
                    ? 'Please wait…'
                    : authMode === 'signup'
                      ? 'Create progressy Account'
                      : 'Sign In'}
                </span>
              </button>
            </form>

            <div className="guest-box">
              <div className="guest-box-info">
                <strong>Limited Guest Mode (Local Only)</strong>
                <p className="muted-text small">
                  Try progressy now with up to {GUEST_LIMITS.maxSchedules} schedules &amp;{' '}
                  {GUEST_LIMITS.maxRuns} runs stored on this device. Sign in to sync across mobile &amp; desktop.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleGuestContinue}
              >
                Continue as Guest
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
