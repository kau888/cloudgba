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
  onAddRoms: (files: FileList | File[]) => void;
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
  onAddRoms,
  onPlayRom,
  onDeleteRom,
  onExportSave,
  onImportSave,
  onOpenDriveModal,
  onSyncAll,
  isSyncingAll,
}) => {
  const romInputRef = useRef<HTMLInputElement>(null);
  const savInputRef = useRef<HTMLInputElement>(null);
  const [importTargetRom, setImportTargetRom] = useState<RomRecord | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) {
      onAddRoms(e.dataTransfer.files);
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

          <button className="btn btn-primary" onClick={() => romInputRef.current?.click()}>
            <FolderPlus size={16} />
            <span>Add GBA ROM</span>
          </button>
        </div>
      </header>

      {!coiReady && (
        <div className="banner banner-warn">
          Cross-Origin Isolation (`SharedArrayBuffer`) is initializing. If loading a game reports an
          isolation error, refresh the page once.
        </div>
      )}

      <input
        ref={romInputRef}
        type="file"
        accept=".gba,application/octet-stream"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onAddRoms(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <input
        ref={savInputRef}
        type="file"
        accept=".sav"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && importTargetRom) {
            onImportSave(importTargetRom, file);
          }
          setImportTargetRom(null);
          e.target.value = '';
        }}
      />

      <main className="library-main">
        {roms.length === 0 ? (
          <div className="empty-state">
            <Gamepad2 size={52} className="empty-icon" />
            <h2>Your GBA Library is Empty</h2>
            <p>
              Drop a <code>.gba</code> ROM file anywhere here or tap <strong>Add GBA ROM</strong>.
              <br />
              ROMs stay 100% on this device. Saves &amp; save states store locally and auto-sync to{' '}
              <code>/GBA_Emulator_Saves</code> in Google Drive when connected.
            </p>
            <button className="btn btn-primary btn-lg" onClick={() => romInputRef.current?.click()}>
              <FolderPlus size={18} />
              Choose .gba ROM File
            </button>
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
