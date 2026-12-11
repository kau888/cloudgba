import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Clock,
  Cloud,
  CloudOff,
  Download,
  FolderPlus,
  Gamepad2,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getRomDisplayName, sortAndFilterRoms } from '../core/librarySort';
import { resolveStateThumbnail } from '../core/stateThumbnail';
import type {
  GoogleUserInfo,
  LibrarySortOption,
  RomRecord,
  SaveStateRecord,
  SyncBadgeState,
} from '../types';

interface LibraryViewProps {
  roms: RomRecord[];
  autoSnapshots: Record<string, SaveStateRecord>;
  lastSavedByGame: Record<string, number>;
  sortBy: LibrarySortOption;
  syncStates: Record<string, SyncBadgeState>;
  isOnline: boolean;
  isGoogleSignedIn: boolean;
  googleUser: GoogleUserInfo | null;
  coiReady: boolean;
  isAddingRom: boolean;
  onAddRoms: (files: File[]) => void;
  onPlayRom: (rom: RomRecord) => void;
  onDeleteRom: (rom: RomRecord) => void;
  onUpdateRomMeta: (
    gameId: string,
    patch: { customName: string; description: string },
  ) => void;
  onChangeSort: (sort: LibrarySortOption) => void;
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
  autoSnapshots,
  lastSavedByGame,
  sortBy,
  syncStates,
  isOnline,
  isGoogleSignedIn,
  googleUser,
  coiReady,
  isAddingRom,
  onAddRoms,
  onPlayRom,
  onDeleteRom,
  onUpdateRomMeta,
  onChangeSort,
  onExportSave,
  onImportSave,
  onOpenDriveModal,
  onSyncAll,
  isSyncingAll,
}) => {
  const savInputRef = useRef<HTMLInputElement>(null);
  const [importTargetRom, setImportTargetRom] = useState<RomRecord | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingRom, setEditingRom] = useState<RomRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');

  const visibleRoms = useMemo(
    () =>
      sortAndFilterRoms(roms, {
        sortBy,
        query: searchQuery,
        lastSavedByGame,
      }),
    [roms, sortBy, searchQuery, lastSavedByGame],
  );

  const openEditModal = (rom: RomRecord) => {
    setEditingRom(rom);
    setEditName(rom.customName ?? '');
    setEditDescription(rom.description ?? '');
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRom) return;
    onUpdateRomMeta(editingRom.gameId, {
      customName: editName,
      description: editDescription,
    });
    setEditingRom(null);
  };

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
          <>
            <div className="library-controls">
              <div className="library-search">
                <Search size={16} className="library-search-icon" />
                <input
                  type="text"
                  className="text-input"
                  placeholder="Search games or descriptions..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="btn btn-icon btn-xs"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div className="library-sort">
                <ArrowUpDown size={15} className="muted-text" />
                <select
                  className="text-input input-sm"
                  aria-label="Sort games by"
                  value={sortBy}
                  onChange={(e) => onChangeSort(e.target.value as LibrarySortOption)}
                >
                  <option value="lastSaved">Sort: Last Saved</option>
                  <option value="lastPlayed">Sort: Last Played</option>
                  <option value="nameAsc">Sort: Name (A → Z)</option>
                  <option value="nameDesc">Sort: Name (Z → A)</option>
                  <option value="dateAdded">Sort: Date Added</option>
                  <option value="sizeDesc">Sort: ROM Size</option>
                </select>
                <span className="muted-text">
                  {visibleRoms.length} of {roms.length}
                </span>
              </div>
            </div>

            {visibleRoms.length === 0 ? (
              <div className="empty-state">
                <p>No games match "{searchQuery}".</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setSearchQuery('')}
                >
                  Clear Search
                </button>
              </div>
            ) : (
              <div className="rom-grid">
                {visibleRoms.map((rom) => {
                  const snapshot = autoSnapshots[rom.gameId];
                  const thumb = snapshot ? resolveStateThumbnail(snapshot) : undefined;
                  const displayName = getRomDisplayName(rom);
                  const lastSavedAt = lastSavedByGame[rom.gameId] ?? 0;
                  return (
                    <article key={rom.gameId} className="rom-card">
                      <div className="rom-card-header">
                        <div>
                          <h3 title={rom.fileName}>{displayName}</h3>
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

                      {thumb && (
                        <div className="rom-snapshot-preview">
                          <img src={thumb} alt={`${displayName} paused snapshot`} />
                          <span className="rom-snapshot-tag">Paused snapshot ready</span>
                        </div>
                      )}

                      {rom.description && (
                        <p className="rom-description">{rom.description}</p>
                      )}

                      <p className="rom-filename" title={rom.fileName}>
                        {rom.fileName}
                      </p>
                      <div className="rom-timestamps">
                        <span>
                          Last saved: {lastSavedAt ? formatRelativeTime(lastSavedAt) : 'Not saved yet'}
                        </span>
                        <span>Last played: {formatRelativeTime(rom.lastPlayedAt)}</span>
                      </div>

                      <div className="rom-actions">
                        <button className="btn btn-primary flex-1" onClick={() => onPlayRom(rom)}>
                          <Play size={16} />
                          {snapshot ? 'Continue' : 'Play'}
                        </button>
                        <button
                          className="btn btn-icon"
                          title="Edit name and description"
                          onClick={() => openEditModal(rom)}
                        >
                          <Pencil size={16} />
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
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {editingRom && (
        <div className="modal-backdrop" onClick={() => setEditingRom(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title">
                <Pencil size={18} />
                <h2>Edit Game Info</h2>
              </div>
              <button className="btn btn-icon" onClick={() => setEditingRom(null)}>
                <X size={18} />
              </button>
            </div>

            <form className="modal-body" onSubmit={handleSaveEdit}>
              <label className="field-label">
                <div className="row-between">
                  <span>Display Name</span>
                  {editName && (
                    <button
                      type="button"
                      className="link-value"
                      onClick={() => setEditName('')}
                    >
                      Reset to "{editingRom.title}"
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  className="text-input"
                  placeholder={editingRom.title}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  maxLength={80}
                />
              </label>

              <label className="field-label">
                Description / Notes
                <textarea
                  className="text-input cheat-textarea"
                  rows={3}
                  placeholder="Add notes (e.g. Nuzlocke run, 6 badges, current team...)"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  maxLength={300}
                />
              </label>

              <div className="row-between">
                <span className="muted-text">ROM: {editingRom.fileName}</span>
                <div className="row-gap">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setEditingRom(null)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary">
                    Save Details
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
