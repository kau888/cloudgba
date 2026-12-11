import type { LibrarySortOption, RomRecord } from '../types';

export function getRomDisplayName(
  rom: Pick<RomRecord, 'title' | 'customName'>,
): string {
  const trimmed = rom.customName?.trim();
  return trimmed ? trimmed : rom.title;
}

export function sortAndFilterRoms(
  roms: RomRecord[],
  options: {
    sortBy: LibrarySortOption;
    query: string;
    lastSavedByGame: Record<string, number>;
  },
): RomRecord[] {
  const q = options.query.trim().toLowerCase();
  const filtered = q
    ? roms.filter((rom) => {
        const display = getRomDisplayName(rom).toLowerCase();
        return (
          display.includes(q) ||
          rom.title.toLowerCase().includes(q) ||
          (rom.description ?? '').toLowerCase().includes(q) ||
          rom.gameCode.toLowerCase().includes(q) ||
          rom.fileName.toLowerCase().includes(q)
        );
      })
    : roms.slice();

  filtered.sort((a, b) => {
    switch (options.sortBy) {
      case 'lastSaved': {
        const sa = options.lastSavedByGame[a.gameId] ?? 0;
        const sb = options.lastSavedByGame[b.gameId] ?? 0;
        if (sb !== sa) return sb - sa;
        if (b.lastPlayedAt !== a.lastPlayedAt) return b.lastPlayedAt - a.lastPlayedAt;
        return b.addedAt - a.addedAt;
      }
      case 'lastPlayed': {
        if (b.lastPlayedAt !== a.lastPlayedAt) return b.lastPlayedAt - a.lastPlayedAt;
        return b.addedAt - a.addedAt;
      }
      case 'nameAsc':
        return getRomDisplayName(a).localeCompare(getRomDisplayName(b), undefined, {
          sensitivity: 'base',
        });
      case 'nameDesc':
        return getRomDisplayName(b).localeCompare(getRomDisplayName(a), undefined, {
          sensitivity: 'base',
        });
      case 'dateAdded':
        return b.addedAt - a.addedAt;
      case 'sizeDesc':
        return b.romBytes.length - a.romBytes.length;
    }
  });

  return filtered;
}
