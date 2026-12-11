import { describe, expect, it } from 'vitest';
import type { RomRecord } from '../../types';
import { getRomDisplayName, sortAndFilterRoms } from '../librarySort';

function makeRom(overrides: Partial<RomRecord> & { gameId: string; title: string }): RomRecord {
  return {
    gameCode: 'BPEE',
    makerCode: '01',
    hasRtc: false,
    sha256: '00000000',
    fileName: `${overrides.title}.gba`,
    romBytes: new Uint8Array(1024),
    addedAt: 100,
    lastPlayedAt: 100,
    ...overrides,
  };
}

describe('librarySort', () => {
  const romA = makeRom({
    gameId: 'A',
    title: 'POKEMON EMER',
    customName: 'Emerald Nuzlocke',
    description: '6 badges, Fortree City',
    addedAt: 1000,
    lastPlayedAt: 5000,
    romBytes: new Uint8Array(16 * 1024),
  });

  const romB = makeRom({
    gameId: 'B',
    title: 'MINISH CAP',
    description: 'Temple of Droplets',
    addedAt: 3000,
    lastPlayedAt: 2000,
    romBytes: new Uint8Array(8 * 1024),
  });

  const romC = makeRom({
    gameId: 'C',
    title: 'ADVANCE WARS',
    addedAt: 2000,
    lastPlayedAt: 8000,
    romBytes: new Uint8Array(32 * 1024),
  });

  const all = [romA, romB, romC];
  const lastSavedByGame = {
    A: 9000,
    B: 12000,
    C: 4000,
  };

  it('uses trimmed customName when present and falls back to title', () => {
    expect(getRomDisplayName(romA)).toBe('Emerald Nuzlocke');
    expect(getRomDisplayName(romB)).toBe('MINISH CAP');
    expect(getRomDisplayName({ title: 'GOLDEN SUN', customName: '   ' })).toBe('GOLDEN SUN');
  });

  it('sorts by lastSaved, lastPlayed, nameAsc, nameDesc, dateAdded, and sizeDesc', () => {
    expect(
      sortAndFilterRoms(all, { sortBy: 'lastSaved', query: '', lastSavedByGame }).map((r) => r.gameId),
    ).toEqual(['B', 'A', 'C']);

    expect(
      sortAndFilterRoms(all, { sortBy: 'lastPlayed', query: '', lastSavedByGame }).map((r) => r.gameId),
    ).toEqual(['C', 'A', 'B']);

    expect(
      sortAndFilterRoms(all, { sortBy: 'nameAsc', query: '', lastSavedByGame }).map((r) => r.gameId),
    ).toEqual(['C', 'A', 'B']); // ADVANCE WARS, Emerald Nuzlocke, MINISH CAP

    expect(
      sortAndFilterRoms(all, { sortBy: 'nameDesc', query: '', lastSavedByGame }).map((r) => r.gameId),
    ).toEqual(['B', 'A', 'C']);

    expect(
      sortAndFilterRoms(all, { sortBy: 'dateAdded', query: '', lastSavedByGame }).map((r) => r.gameId),
    ).toEqual(['B', 'C', 'A']);

    expect(
      sortAndFilterRoms(all, { sortBy: 'sizeDesc', query: '', lastSavedByGame }).map((r) => r.gameId),
    ).toEqual(['C', 'A', 'B']);
  });

  it('filters by query across custom name, original title, and description', () => {
    expect(
      sortAndFilterRoms(all, { sortBy: 'nameAsc', query: 'fortree', lastSavedByGame }).map(
        (r) => r.gameId,
      ),
    ).toEqual(['A']);

    expect(
      sortAndFilterRoms(all, { sortBy: 'nameAsc', query: 'pokemon emer', lastSavedByGame }).map(
        (r) => r.gameId,
      ),
    ).toEqual(['A']);

    expect(
      sortAndFilterRoms(all, { sortBy: 'nameAsc', query: 'droplets', lastSavedByGame }).map(
        (r) => r.gameId,
      ),
    ).toEqual(['B']);
  });
});
