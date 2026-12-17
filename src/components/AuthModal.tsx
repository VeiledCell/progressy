import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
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
  createGuestSession,
  decodeGoogleJwtPayload,
  getGoogleClientId,
  GUEST_LIMITS,
  loginLocalAccount,
  loginWithGoogleProfile,
  registerLocalAccount,
  saveSession,
} from '../utils/auth';

interface AuthModalProps {
  currentUser: UserSession;
  reasonMessage?: string | null;
  canDismiss?: boolean;
  onAuthenticated: (session: UserSession, importedGuest?: boolean) => void;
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
  canDismiss = true,
  onAuthenticated,
  onSignOut,
  onClose,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'google_form'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [googleEmail, setGoogleEmail] = useState('');
  const [googleName, setGoogleName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const googleClientId = getGoogleClientId();

  // Load real Google Identity Services button when VITE_GOOGLE_CLIENT_ID is configured
  useEffect(() => {
    if (!googleClientId || currentUser.provider !== 'guest') return;

    const initGis = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: (response) => {
          const decoded = decodeGoogleJwtPayload(response.credential);
          if (decoded?.email) {
            const session = loginWithGoogleProfile({
              id: decoded.sub ? `google-${decoded.sub}` : undefined,
              name: decoded.name || decoded.email.split('@')[0],
              email: decoded.email,
              avatarUrl: decoded.picture,
            });
            onAuthenticated(session, true);
          }
        },
      });
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_blue',
        size: 'large',
        width: 360,
        text: 'continue_with',
        shape: 'pill',
      });
    };

    if (window.google?.accounts?.id) {
      initGis();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initGis;
    document.head.appendChild(script);
  }, [googleClientId, currentUser.provider, onAuthenticated]);

  const handleLocalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result =
        authMode === 'signup'
          ? await registerLocalAccount(name, email, password)
          : await loginLocalAccount(email, password);
      if (result.error) {
        setError(result.error);
      } else if (result.session) {
        onAuthenticated(result.session, true);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLocalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanEmail = googleEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter your Google email address (e.g. you@gmail.com).');
      return;
    }
    const session = loginWithGoogleProfile({
      name: googleName.trim() || cleanEmail.split('@')[0],
      email: cleanEmail,
    });
    onAuthenticated(session, true);
  };

  const handleGuestContinue = () => {
    const guest = createGuestSession();
    saveSession(guest);
    onAuthenticated(guest, false);
  };

  // Already signed in (Account Overview)
  if (currentUser.provider !== 'guest') {
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Account">
        <div className="modal-card card auth-modal">
          <div className="modal-header">
            <div>
              <span className="active-pill">
                {currentUser.provider === 'google' ? 'Google Account' : 'progressy Account'}
              </span>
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
                <CheckCircle2 size={13} /> Full unlimited access unlocked
              </span>
            </div>
          </div>

          <ul className="feature-perks-list">
            <li>Unlimited saved & duplicated time structures</li>
            <li>Full session analytics history & 1-click coaching</li>
            <li>Shareable progress cards & interactive friend links</li>
            <li>Natural neural voices & Studio AI voice support</li>
          </ul>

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

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Sign in to progressy">
      <div className="modal-card card auth-modal">
        <div className="modal-header">
          <div>
            <span className="active-pill">progressy account</span>
            <h2>Sign in to unlock everything</h2>
          </div>
          {canDismiss && (
            <button type="button" className="btn btn-ghost btn-xs" onClick={onClose}>
              <X size={18} />
            </button>
          )}
        </div>

        {reasonMessage && (
          <div className="auth-reason-banner">
            <Sparkles size={16} />
            <span>{reasonMessage}</span>
          </div>
        )}

        {/* Google Sign-In Section */}
        {authMode !== 'google_form' ? (
          <div className="google-auth-section">
            {googleClientId ? (
              <div ref={googleBtnRef} className="gis-btn-slot" />
            ) : (
              <button
                type="button"
                className="btn btn-google"
                onClick={() => {
                  setError(null);
                  setAuthMode('google_form');
                }}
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
        ) : (
          <form className="auth-form" onSubmit={handleGoogleLocalSubmit}>
            <div className="google-header-bar">
              <strong>Continue with Google</strong>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setAuthMode('login')}
              >
                Back
              </button>
            </div>
            <p className="muted-text small">
              Enter your Google account details to sign in locally. To connect live Google OAuth in production, set <code>VITE_GOOGLE_CLIENT_ID</code> in <code>.env</code>.
            </p>
            <div className="form-group">
              <label htmlFor="google-email">Google Email</label>
              <input
                id="google-email"
                type="email"
                className="text-input"
                value={googleEmail}
                onChange={(e) => setGoogleEmail(e.target.value)}
                placeholder="you@gmail.com"
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="google-name">Display Name</label>
              <input
                id="google-name"
                type="text"
                className="text-input"
                value={googleName}
                onChange={(e) => setGoogleName(e.target.value)}
                placeholder="Alex Rivera"
              />
            </div>
            {error && <div className="error-banner">{error}</div>}
            <button type="submit" className="btn btn-primary">
              <ShieldCheck size={16} />
              <span>Sign in with Google</span>
            </button>
          </form>
        )}

        {authMode !== 'google_form' && (
          <>
            <div className="auth-divider">
              <span>or use your progressy login</span>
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

            <form className="auth-form" onSubmit={handleLocalSubmit}>
              {authMode === 'signup' && (
                <div className="form-group">
                  <label htmlFor="auth-name">
                    <User size={13} /> Display Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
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
                  type="email"
                  className="text-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="auth-pass">
                  <Lock size={13} /> Password
                </label>
                <input
                  id="auth-pass"
                  type="password"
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

            {/* Limited Guest Mode Option */}
            <div className="guest-box">
              <div className="guest-box-info">
                <strong>Limited Guest Mode</strong>
                <p className="muted-text small">
                  Try the alarmed timer runner now with up to {GUEST_LIMITS.maxSchedules} schedules & {GUEST_LIMITS.maxRuns} saved runs. Sign in anytime to unlock unlimited schedules, friend sharing, and Studio AI voices.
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
