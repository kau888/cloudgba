import React, { useRef, useState } from 'react';
import {
  Clock,
  Cloud,
  CloudOff,
  Download,
  FolderPlus,
  Gamepad2,
  Play,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { GoogleUserInfo, RomRecord, SyncBadgeState } from '../types';

interface LibraryViewProps {
  roms: RomRecord[];
  syncStates: Record<string, SyncBadgeState>;
  isOnline: boolean;
  isGoogleSignedIn: boolean;
  googleUser: GoogleUserInfo | null;
  coiReady: boolean;
  isAddingRom: boolean;
  onAddRoms: (files: File[]) => void;
  onPlayRom: (rom: RomRecord) => void;
  onDeleteRom: (rom: RomRecord) => void;
  onExportSave: (rom: RomRecord) => void;
  onImportSave: (rom: RomRecord, file: File) => void;
  onOpenDriveModal: () => void;
  onSyncAll: () => void;
  isSyncingAll: boolean;
}

function formatRelativeTime(ts: number): string {
  if (!ts) return 'Never played';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString();
}

function renderSyncBadge(state: SyncBadgeState | undefined, signedIn: boolean) {
  if (!signedIn) {
    return <span className="badge badge-muted">Local Only</span>;
  }
  switch (state) {
    case 'syncing':
      return <span className="badge badge-accent">Syncing...</span>;
    case 'synced':
      return <span className="badge badge-success">Synced</span>;
    case 'conflict':
      return <span className="badge badge-warn">Conflict</span>;
    case 'error':
      return <span className="badge badge-danger">Sync Error</span>;
    default:
      return <span className="badge badge-muted">Pending Sync</span>;
  }
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  roms,
  syncStates,
  isOnline,
  isGoogleSignedIn,
  googleUser,
  coiReady,
  isAddingRom,
  onAddRoms,
  onPlayRom,
  onDeleteRom,
  onExportSave,
  onImportSave,
  onOpenDriveModal,
  onSyncAll,
  isSyncingAll,
}) => {
  const savInputRef = useRef<HTMLInputElement>(null);
  const [importTargetRom, setImportTargetRom] = useState<RomRecord | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const dropped = Array.from(e.dataTransfer.files ?? []);
    if (dropped.length > 0) {
      onAddRoms(dropped);
    }
  };

  return (
    <div
      className={`library-shell ${dragOver ? 'drag-active' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <header className="top-bar">
        <div className="brand">
          <div className="brand-icon">
            <Gamepad2 size={22} />
          </div>
          <div>
            <h1>CloudGBA</h1>
            <p className="brand-sub">Offline GBA + Google Drive Sync</p>
          </div>
        </div>

        <div className="top-actions">
          <span className={`pill ${isOnline ? 'pill-online' : 'pill-offline'}`}>
            {isOnline ? 'Online' : 'Offline Mode'}
          </span>

          <button className="btn btn-secondary" onClick={onOpenDriveModal}>
            {isGoogleSignedIn ? <Cloud size={16} /> : <CloudOff size={16} />}
            <span>
              {isGoogleSignedIn
                ? googleUser?.displayName || 'Drive Connected'
                : 'Connect Google Drive'}
            </span>
          </button>

          {isGoogleSignedIn && (
            <button
              className="btn btn-secondary"
              onClick={onSyncAll}
              disabled={!isOnline || isSyncingAll}
              title="Sync all saves with Google Drive"
            >
              <RefreshCw size={16} className={isSyncingAll ? 'spin' : ''} />
              <span className="hide-sm">Sync All</span>
            </button>
          )}

          <label
            htmlFor="cloudgba-rom-input"
            className={`btn btn-primary ${isAddingRom ? 'btn-disabled' : ''}`}
          >
            <FolderPlus size={16} />
            <span>{isAddingRom ? 'Adding ROM...' : 'Add GBA ROM'}</span>
          </label>
        </div>
      </header>

      {!coiReady && (
        <div className="banner banner-warn">
          Cross-Origin Isolation (`SharedArrayBuffer`) is initializing. If loading a game reports an
          isolation error, refresh the page once.
        </div>
      )}

      <input
        id="cloudgba-rom-input"
        className="sr-only-input"
        type="file"
        multiple
        disabled={isAddingRom}
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (picked.length > 0) {
            onAddRoms(picked);
          }
        }}
      />

      <input
        ref={savInputRef}
        className="sr-only-input"
        type="file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const target = importTargetRom;
          setImportTargetRom(null);
          e.target.value = '';
          if (file && target) {
            onImportSave(target, file);
          }
        }}
      />

      <main className="library-main">
        {roms.length === 0 ? (
          <div className="empty-state">
            <Gamepad2 size={52} className="empty-icon" />
            <h2>Your GBA Library is Empty</h2>
            <p>
              Drop a <code>.gba</code> or <code>.zip</code> ROM file anywhere here or tap{' '}
              <strong>Add GBA ROM</strong>.
              <br />
              ROMs stay 100% on this device. Saves &amp; save states store locally and auto-sync to{' '}
              <code>/GBA_Emulator_Saves</code> in Google Drive when connected.
            </p>
            <label
              htmlFor="cloudgba-rom-input"
              className={`btn btn-primary btn-lg ${isAddingRom ? 'btn-disabled' : ''}`}
            >
              <FolderPlus size={18} />
              {isAddingRom ? 'Adding ROM...' : 'Choose .gba or .zip ROM'}
            </label>
          </div>
        ) : (
          <div className="rom-grid">
            {roms.map((rom) => (
              <article key={rom.gameId} className="rom-card">
                <div className="rom-card-header">
                  <div>
                    <h3 title={rom.fileName}>{rom.title}</h3>
                    <div className="rom-meta">
                      <span>{rom.gameCode}</span>
                      <span>•</span>
                      <span>{(rom.romBytes.length / (1024 * 1024)).toFixed(1)} MB</span>
                      {rom.hasRtc && (
                        <span className="badge badge-rtc" title="Real-Time Clock supported">
                          <Clock size={11} /> RTC
                        </span>
                      )}
                    </div>
                  </div>
                  {renderSyncBadge(syncStates[rom.gameId], isGoogleSignedIn)}
                </div>

                <p className="rom-filename" title={rom.fileName}>
                  {rom.fileName}
                </p>
                <p className="rom-played">Last played: {formatRelativeTime(rom.lastPlayedAt)}</p>

                <div className="rom-actions">
                  <button className="btn btn-primary flex-1" onClick={() => onPlayRom(rom)}>
                    <Play size={16} />
                    Play
                  </button>
                  <button
                    className="btn btn-icon"
                    title="Export .sav file"
                    onClick={() => onExportSave(rom)}
                  >
                    <Download size={16} />
                  </button>
                  <button
                    className="btn btn-icon"
                    title="Import .sav file"
                    onClick={() => {
                      setImportTargetRom(rom);
                      savInputRef.current?.click();
                    }}
                  >
                    <Upload size={16} />
                  </button>
                  <button
                    className="btn btn-icon btn-danger-ghost"
                    title="Remove game from library"
                    onClick={() => onDeleteRom(rom)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};
