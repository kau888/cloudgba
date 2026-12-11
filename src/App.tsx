import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ConflictModal } from './components/ConflictModal';
import { DriveModal } from './components/DriveModal';
import { EmulatorView } from './components/EmulatorView';
import { LibraryView } from './components/LibraryView';
import { getRomDisplayName } from './core/librarySort';
import { extractGbaRomsFromFile } from './core/romLoader';
import { buildGameId, computeSha256, parseGbaHeader } from './core/romMetadata';
import {
  getStoredUser,
  getValidGoogleToken,
  handleOAuthRedirectCallback,
} from './sync/googleAuth';
import { DriveAuthExpiredError, GoogleDriveClient } from './sync/googleDriveClient';
import { loadAppSettings, localDb, saveAppSettings } from './sync/localDb';
import { serializeCheatsPayload, SyncEngine } from './sync/syncEngine';
import type {
  AppSettings,
  CheatEntry,
  GoogleUserInfo,
  MemoryWatch,
  RomRecord,
  SaveStateRecord,
  SyncBadgeState,
  SyncConflict,
} from './types';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());
  const [roms, setRoms] = useState<RomRecord[]>([]);
  const [autoSnapshots, setAutoSnapshots] = useState<Record<string, SaveStateRecord>>({});
  const [lastSavedByGame, setLastSavedByGame] = useState<Record<string, number>>({});
  const [activeRom, setActiveRom] = useState<RomRecord | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isSignedIn, setIsSignedIn] = useState<boolean>(() => getValidGoogleToken() !== null);
  const [googleUser, setGoogleUser] = useState<GoogleUserInfo | null>(() => getStoredUser());
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [syncStates, setSyncStates] = useState<Record<string, SyncBadgeState>>({});
  const [conflictQueue, setConflictQueue] = useState<SyncConflict[]>([]);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [isAddingRom, setIsAddingRom] = useState(false);
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const pendingPlayRomRef = useRef<RomRecord | null>(null);

  const createSyncEngine = useCallback(() => {
    const drive = new GoogleDriveClient(() => getValidGoogleToken());
    return new SyncEngine(localDb, drive, settings.deviceName);
  }, [settings.deviceName]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4000);
  }, []);

  const refreshLibrary = useCallback(async () => {
    const list = await localDb.listRoms();
    const snapshots: Record<string, SaveStateRecord> = {};
    const lastSaved: Record<string, number> = {};
    await Promise.all(
      list.map(async (rom) => {
        const [saveRec, states] = await Promise.all([
          localDb.getSave(rom.gameId),
          localDb.listSaveStates(rom.gameId),
        ]);
        const auto = states.find((s) => s.slot === 0);
        if (auto) snapshots[rom.gameId] = auto;
        const newest = Math.max(
          saveRec?.updatedAt ?? 0,
          ...states.map((s) => s.updatedAt),
        );
        if (newest > 0) lastSaved[rom.gameId] = newest;
      }),
    );
    setRoms(list);
    setAutoSnapshots(snapshots);
    setLastSavedByGame(lastSaved);
  }, []);

  // Load library & handle OAuth redirect callback on startup
  useEffect(() => {
    const init = async () => {
      const oauth = await handleOAuthRedirectCallback();
      setIsSignedIn(getValidGoogleToken() !== null);
      setGoogleUser(getStoredUser());
      if (oauth.error) {
        showToast(oauth.error);
      } else if (oauth.signedIn && window.location.hash === '') {
        // Refresh user status silently
      }
      await refreshLibrary();
    };
    void init();
  }, [refreshLibrary, showToast]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const syncSingleGame = useCallback(
    async (gameId: string, gameTitle: string): Promise<SyncConflict[]> => {
      if (!navigator.onLine || !getValidGoogleToken()) {
        return [];
      }
      setSyncStates((prev) => ({ ...prev, [gameId]: 'syncing' }));
      try {
        const engine = createSyncEngine();
        const res = await engine.syncGame(gameId, gameTitle);
        if (res.conflicts.length > 0) {
          setSyncStates((prev) => ({ ...prev, [gameId]: 'conflict' }));
          setConflictQueue((prev) => {
            const existingIds = new Set(prev.map((c) => c.id));
            const added = res.conflicts.filter((c) => !existingIds.has(c.id));
            return [...prev, ...added];
          });
        } else {
          setSyncStates((prev) => ({ ...prev, [gameId]: 'synced' }));
          setLastSyncMessage(`Synced ${gameTitle} at ${new Date().toLocaleTimeString()}`);
          if (res.downloaded > 0) {
            await refreshLibrary();
          }
        }
        return res.conflicts;
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setIsSignedIn(false);
          setGoogleUser(null);
        }
        setSyncStates((prev) => ({ ...prev, [gameId]: 'error' }));
        showToast(err instanceof Error ? err.message : 'Google Drive sync failed');
        return [];
      }
    },
    [createSyncEngine, refreshLibrary, showToast],
  );

  const handleSyncAll = useCallback(async () => {
    if (!navigator.onLine || !getValidGoogleToken()) return;
    setIsSyncingAll(true);
    try {
      for (const rom of roms) {
        await syncSingleGame(rom.gameId, rom.title);
      }
    } finally {
      setIsSyncingAll(false);
    }
  }, [roms, syncSingleGame]);

  const handleAddRoms = async (files: File[]) => {
    if (files.length === 0) return;
    setIsAddingRom(true);
    let addedCount = 0;
    let lastTitle = '';

    try {
      for (const file of files) {
        const extractedRoms = await extractGbaRomsFromFile(file);
        for (const item of extractedRoms) {
          const header = parseGbaHeader(item.bytes);
          const sha256 = await computeSha256(item.bytes);
          const gameId = buildGameId(header.title, sha256, item.fileName);
          const existing = await localDb.getRom(gameId);
          const title =
            header.title === 'UNTITLED GBA'
              ? item.fileName.replace(/\.gba$/i, '')
              : header.title;

          const record: RomRecord = {
            gameId,
            title,
            customName: existing?.customName,
            description: existing?.description,
            gameCode: header.gameCode,
            makerCode: header.makerCode,
            hasRtc: header.hasRtc,
            sha256,
            fileName: item.fileName,
            romBytes: item.bytes,
            addedAt: existing?.addedAt ?? Date.now(),
            lastPlayedAt: existing?.lastPlayedAt ?? 0,
          };
          await localDb.putRom(record);
          void syncSingleGame(record.gameId, getRomDisplayName(record));
          addedCount++;
          lastTitle = getRomDisplayName(record);
        }
      }

      await refreshLibrary();
      if (addedCount === 1) {
        showToast(`Added ${lastTitle}`);
      } else if (addedCount > 1) {
        showToast(`Added ${addedCount} GBA games`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add ROM');
    } finally {
      setIsAddingRom(false);
    }
  };

  const launchRom = async (rom: RomRecord) => {
    const updated = { ...rom, lastPlayedAt: Date.now() };
    await localDb.putRom(updated);
    setActiveRom(updated);
    await refreshLibrary();
  };

  const handleUpdateRomMeta = async (
    gameId: string,
    patch: { customName: string; description: string },
  ) => {
    const existing = await localDb.getRom(gameId);
    if (!existing) return;
    const customName = patch.customName.trim();
    const description = patch.description.trim();
    const updated: RomRecord = {
      ...existing,
      customName: customName || undefined,
      description: description || undefined,
    };
    await localDb.putRom(updated);
    await refreshLibrary();
    showToast('Saved game details.');
  };

  const handlePlayRom = async (rom: RomRecord) => {
    const displayName = getRomDisplayName(rom);
    if (isOnline && getValidGoogleToken()) {
      const conflicts = await syncSingleGame(rom.gameId, displayName);
      if (conflicts.length > 0) {
        pendingPlayRomRef.current = rom;
        return;
      }
    }
    await launchRom(rom);
  };

  const handleDeleteRom = async (rom: RomRecord) => {
    await localDb.deleteGame(rom.gameId);
    await refreshLibrary();
    showToast(`Removed ${getRomDisplayName(rom)} from this device (Drive saves untouched).`);
  };

  const handleExportSave = async (rom: RomRecord) => {
    const save = await localDb.getSave(rom.gameId);
    if (!save || save.data.length === 0) {
      showToast(`No local .sav found yet for ${rom.title}.`);
      return;
    }
    const copy = new Uint8Array(save.data.byteLength);
    copy.set(save.data);
    const blob = new Blob([copy], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = rom.fileName.replace(/\.gba$/i, '.sav');
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSave = async (rom: RomRecord, file: File) => {
    const data = new Uint8Array(await file.arrayBuffer());
    const sha256 = await computeSha256(data);
    await localDb.putSave({
      gameId: rom.gameId,
      data,
      sha256,
      updatedAt: Date.now(),
    });
    showToast(`Imported save for ${rom.title}.`);
    void syncSingleGame(rom.gameId, rom.title);
  };

  const handlePersistSave = useCallback(
    async (gameId: string, saveBytes: Uint8Array) => {
      const prev = await localDb.getSave(gameId);
      const sha256 = await computeSha256(saveBytes);
      await localDb.putSave({
        gameId,
        data: saveBytes,
        sha256,
        updatedAt: Date.now(),
        lastSyncedSha256: prev?.lastSyncedSha256,
        lastSyncedDriveTime: prev?.lastSyncedDriveTime,
      });
      const title = roms.find((r) => r.gameId === gameId)?.title ?? gameId;
      void syncSingleGame(gameId, title);
    },
    [roms, syncSingleGame],
  );

  const handlePersistState = useCallback(
    async (record: SaveStateRecord) => {
      const prev = await localDb.getSaveState(record.gameId, record.slot);
      await localDb.putSaveState({
        ...record,
        lastSyncedSha256: prev?.lastSyncedSha256,
        lastSyncedDriveTime: prev?.lastSyncedDriveTime,
      });
      const title = roms.find((r) => r.gameId === record.gameId)?.title ?? record.gameId;
      void syncSingleGame(record.gameId, title);
    },
    [roms, syncSingleGame],
  );

  const handlePersistCheats = useCallback(
    async (gameId: string, cheats: CheatEntry[], watches: MemoryWatch[]) => {
      const prev = await localDb.getCheats(gameId);
      const bytes = serializeCheatsPayload({ cheats, watches });
      const sha256 = await computeSha256(bytes);
      await localDb.putCheats({
        gameId,
        cheats,
        watches,
        sha256,
        updatedAt: Date.now(),
        lastSyncedSha256: prev?.lastSyncedSha256,
        lastSyncedDriveTime: prev?.lastSyncedDriveTime,
      });
      const title = roms.find((r) => r.gameId === gameId)?.title ?? gameId;
      void syncSingleGame(gameId, title);
    },
    [roms, syncSingleGame],
  );

  const handleResolveConflict = async (choice: 'local' | 'cloud') => {
    const current = conflictQueue[0];
    if (!current) return;
    setResolvingConflict(true);
    try {
      const engine = createSyncEngine();
      await engine.resolveConflict(current, choice);
      const remaining = conflictQueue.slice(1);
      setConflictQueue(remaining);
      const stillHasConflictForGame = remaining.some((c) => c.gameId === current.gameId);
      if (!stillHasConflictForGame) {
        setSyncStates((prev) => ({ ...prev, [current.gameId]: 'synced' }));
        if (pendingPlayRomRef.current?.gameId === current.gameId) {
          const toLaunch = pendingPlayRomRef.current;
          pendingPlayRomRef.current = null;
          await launchRom(toLaunch);
        }
      }
      showToast('Conflict resolved and backup saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to resolve conflict');
    } finally {
      setResolvingConflict(false);
    }
  };

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveAppSettings(next);
      return next;
    });
  };

  return (
    <>
      {activeRom ? (
        <EmulatorView
          rom={activeRom}
          settings={settings}
          syncState={syncStates[activeRom.gameId] ?? 'local'}
          isGoogleSignedIn={isSignedIn}
          onUpdateSettings={handleUpdateSettings}
          onPersistSave={handlePersistSave}
          onPersistState={handlePersistState}
          onPersistCheats={handlePersistCheats}
          onSyncNow={(gameId) => syncSingleGame(gameId, activeRom.title).then(() => undefined)}
          onNotify={showToast}
          onExit={async () => {
            const exiting = activeRom;
            setActiveRom(null);
            await syncSingleGame(exiting.gameId, exiting.title);
            await refreshLibrary();
          }}
        />
      ) : (
        <LibraryView
          roms={roms}
          autoSnapshots={autoSnapshots}
          lastSavedByGame={lastSavedByGame}
          sortBy={settings.librarySort}
          syncStates={syncStates}
          isOnline={isOnline}
          isGoogleSignedIn={isSignedIn}
          googleUser={googleUser}
          coiReady={typeof window !== 'undefined' ? Boolean(window.crossOriginIsolated) : true}
          isAddingRom={isAddingRom}
          onAddRoms={(files) => void handleAddRoms(files)}
          onPlayRom={(rom) => void handlePlayRom(rom)}
          onDeleteRom={(rom) => void handleDeleteRom(rom)}
          onUpdateRomMeta={(gameId, patch) => void handleUpdateRomMeta(gameId, patch)}
          onChangeSort={(librarySort) => handleUpdateSettings({ librarySort })}
          onExportSave={(rom) => void handleExportSave(rom)}
          onImportSave={(rom, file) => void handleImportSave(rom, file)}
          onOpenDriveModal={() => setDriveModalOpen(true)}
          onSyncAll={() => void handleSyncAll()}
          isSyncingAll={isSyncingAll}
        />
      )}

      <DriveModal
        open={driveModalOpen}
        isSignedIn={isSignedIn}
        user={googleUser}
        isOnline={isOnline}
        lastSyncMessage={lastSyncMessage}
        onClose={() => setDriveModalOpen(false)}
        onAuthChange={() => {
          setIsSignedIn(getValidGoogleToken() !== null);
          setGoogleUser(getStoredUser());
        }}
        onSyncAll={() => void handleSyncAll()}
        isSyncing={isSyncingAll}
      />

      <ConflictModal
        conflict={conflictQueue[0] ?? null}
        resolving={resolvingConflict}
        onResolve={(choice) => void handleResolveConflict(choice)}
      />

      {toast && <div className="toast">{toast}</div>}
    </>
  );
};
