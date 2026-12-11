import React, { useState } from 'react';
import { Check, Cloud, Copy, HelpCircle, LogOut, RefreshCw, X } from 'lucide-react';
import {
  getGoogleClientId,
  getRedirectUri,
  setGoogleClientId,
  signOutGoogle,
  startGoogleSignIn,
} from '../sync/googleAuth';
import { DRIVE_ROOT_FOLDER_NAME } from '../sync/googleDriveClient';
import type { GoogleUserInfo } from '../types';

interface DriveModalProps {
  open: boolean;
  isSignedIn: boolean;
  user: GoogleUserInfo | null;
  isOnline: boolean;
  lastSyncMessage: string | null;
  onClose: () => void;
  onAuthChange: () => void;
  onSyncAll: () => void;
  isSyncing: boolean;
}

export const DriveModal: React.FC<DriveModalProps> = ({
  open,
  isSignedIn,
  user,
  isOnline,
  lastSyncMessage,
  onClose,
  onAuthChange,
  onSyncAll,
  isSyncing,
}) => {
  const [clientId, setClientIdState] = useState(() => getGoogleClientId());
  const [showGuide, setShowGuide] = useState(() => !getGoogleClientId());
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  if (!open) return null;

  const currentOrigin = window.location.origin;
  const currentRedirect = getRedirectUri();

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSaveAndSignIn = () => {
    setError(null);
    const trimmed = clientId.trim();
    if (!trimmed) {
      setError('Paste your Google OAuth Web Client ID first.');
      return;
    }
    setGoogleClientId(trimmed);
    try {
      startGoogleSignIn(trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start Google sign-in');
    }
  };

  const handleSignOut = () => {
    signOutGoogle();
    onAuthChange();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <Cloud size={20} />
            <h2>Google Drive Save Sync</h2>
          </div>
          <button className="btn btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <p className="muted-text">
            Saves always write locally first for offline play, then sync automatically to{' '}
            <code>/{DRIVE_ROOT_FOLDER_NAME}/&lt;Game&gt;/</code> in your Google Drive so you can
            continue on Windows or Android.
          </p>

          {isSignedIn ? (
            <div className="drive-status-box">
              <div>
                <strong>{user?.displayName || 'Connected to Google Drive'}</strong>
                {user?.emailAddress && <div className="muted-text">{user.emailAddress}</div>}
                {lastSyncMessage && <div className="sync-msg">{lastSyncMessage}</div>}
              </div>
              <div className="row-gap">
                <button
                  className="btn btn-primary"
                  onClick={onSyncAll}
                  disabled={!isOnline || isSyncing}
                >
                  <RefreshCw size={15} className={isSyncing ? 'spin' : ''} />
                  Sync All Games
                </button>
                <button className="btn btn-secondary" onClick={handleSignOut}>
                  <LogOut size={15} />
                  Disconnect
                </button>
              </div>
            </div>
          ) : (
            <div className="form-stack">
              <label className="field-label">
                Google OAuth Web Client ID
                <input
                  type="text"
                  className="text-input"
                  placeholder="1234567890-abcdefg.apps.googleusercontent.com"
                  value={clientId}
                  onChange={(e) => setClientIdState(e.target.value)}
                />
              </label>

              {error && <div className="banner banner-danger">{error}</div>}

              <div className="row-gap">
                <button
                  className="btn btn-primary"
                  onClick={handleSaveAndSignIn}
                  disabled={!isOnline}
                >
                  <Cloud size={16} />
                  Sign In with Google Drive
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => setGoogleClientId(clientId)}
                >
                  Save Client ID Only
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            className="guide-toggle"
            onClick={() => setShowGuide((v) => !v)}
          >
            <HelpCircle size={15} />
            <span>{showGuide ? 'Hide' : 'Show'} 5-Minute Google Cloud OAuth Setup Guide</span>
          </button>

          {showGuide && (
            <div className="guide-box">
              <ol>
                <li>
                  Open Google Cloud Console → <strong>APIs &amp; Services → Library</strong> →
                  enable <strong>Google Drive API</strong>.
                </li>
                <li>
                  Go to <strong>Google Auth platform → Branding / Audience</strong> → set App Name{' '}
                  <code>CloudGBA</code> and add your Gmail under <strong>Test users</strong> (no
                  verification needed for personal use).
                </li>
                <li>
                  Go to <strong>Clients → Create Client → Web application</strong> and add these
                  exact URLs:
                </li>
              </ol>

              <div className="copy-row">
                <span>Authorized JavaScript origin:</span>
                <code>{currentOrigin}</code>
                <button
                  type="button"
                  className="btn btn-icon"
                  onClick={() => copyText('origin', currentOrigin)}
                >
                  {copiedField === 'origin' ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>

              <div className="copy-row">
                <span>Authorized redirect URI:</span>
                <code>{currentRedirect}</code>
                <button
                  type="button"
                  className="btn btn-icon"
                  onClick={() => copyText('redirect', currentRedirect)}
                >
                  {copiedField === 'redirect' ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>

              <p className="muted-text">
                Paste the generated <strong>Client ID</strong> above (no Client Secret needed). The
                same Client ID works on both Windows and Android.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
