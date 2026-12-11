export type GbaButton =
  | 'A'
  | 'B'
  | 'L'
  | 'R'
  | 'Start'
  | 'Select'
  | 'Up'
  | 'Down'
  | 'Left'
  | 'Right';

export const GBA_BUTTONS: GbaButton[] = [
  'Up',
  'Down',
  'Left',
  'Right',
  'A',
  'B',
  'L',
  'R',
  'Start',
  'Select',
];

export type AspectMode = 'fit' | 'integer' | 'fill';

export type TouchVisibility = 'auto' | 'always' | 'hidden';

export type LibrarySortOption =
  | 'lastSaved'
  | 'lastPlayed'
  | 'nameAsc'
  | 'nameDesc'
  | 'dateAdded'
  | 'sizeDesc';

export type KeyBindings = Record<GbaButton | 'FastForward', string>;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  A: 'KeyX',
  B: 'KeyZ',
  L: 'KeyA',
  R: 'KeyS',
  Start: 'Enter',
  Select: 'ShiftRight',
  FastForward: 'Space',
};

export interface AppSettings {
  aspectMode: AspectMode;
  lcdFilter: boolean;
  showStatusHud: boolean;
  volume: number;
  fastForwardMultiplier: number;
  touchVisibility: TouchVisibility;
  showTouchFastForward: boolean;
  touchOpacity: number;
  touchScale: number;
  touchBottomOffset: number;
  deviceName: string;
  librarySort: LibrarySortOption;
  keyBindings: KeyBindings;
}

export interface RomRecord {
  gameId: string;
  title: string;
  customName?: string;
  description?: string;
  gameCode: string;
  makerCode: string;
  hasRtc: boolean;
  sha256: string;
  fileName: string;
  romBytes: Uint8Array;
  addedAt: number;
  lastPlayedAt: number;
}

export interface SaveRecord {
  gameId: string;
  data: Uint8Array;
  sha256: string;
  updatedAt: number;
  lastSyncedSha256?: string;
  lastSyncedDriveTime?: string;
}

export interface SaveStateRecord {
  id: string;
  gameId: string;
  slot: number;
  data: Uint8Array;
  thumbnail?: string;
  sha256: string;
  updatedAt: number;
  lastSyncedSha256?: string;
  lastSyncedDriveTime?: string;
}

export interface CheatEntry {
  id: string;
  name: string;
  code: string;
  enabled: boolean;
}

export type MemoryDataType = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32';

export type MemoryRegion = 'all' | 'ewram' | 'iwram';

export type MemoryScanMode =
  | 'exact'
  | 'unknown'
  | 'increased'
  | 'decreased'
  | 'changed'
  | 'unchanged'
  | 'greater'
  | 'less';

export interface MemoryWatch {
  id: string;
  label: string;
  address: number;
  dataType: MemoryDataType;
  value: number;
  frozen: boolean;
  displayHex: boolean;
}

export interface GameCheatsRecord {
  gameId: string;
  cheats: CheatEntry[];
  watches: MemoryWatch[];
  sha256: string;
  updatedAt: number;
  lastSyncedSha256?: string;
  lastSyncedDriveTime?: string;
}

export interface BackupRecord {
  id: string;
  gameId: string;
  fileName: string;
  source: 'local' | 'cloud';
  data: Uint8Array;
  createdAt: number;
}

export type SyncBadgeState = 'local' | 'syncing' | 'synced' | 'conflict' | 'error';

export type SyncArtifactKind = 'save' | 'state' | 'cheats';

export interface SyncConflict {
  id: string;
  gameId: string;
  gameTitle: string;
  kind: SyncArtifactKind;
  slot?: number;
  fileName: string;
  fileLabel: string;
  localData: Uint8Array;
  localSha256: string;
  localUpdatedAt: number;
  remoteFileId: string;
  remoteData: Uint8Array;
  remoteSha256: string;
  remoteUpdatedAt: number;
  remoteDevice: string;
}

export interface GoogleUserInfo {
  displayName: string;
  emailAddress: string;
  photoLink?: string;
}
