import { describe, expect, it } from 'vitest';
import { buildGameId, computeSha256, parseGbaHeader } from '../romMetadata';

describe('romMetadata', () => {
  it('parses GBA header title, gameCode, makerCode, and detects RTC marker', () => {
    const rom = new Uint8Array(512);
    const enc = new TextEncoder();
    rom.set(enc.encode('POKEMON EMER'), 0xa0);
    rom.set(enc.encode('BPEE'), 0xac);
    rom.set(enc.encode('01'), 0xb0);
    rom.set(enc.encode('SIIRTC_V001'), 0x140);

    const parsed = parseGbaHeader(rom);
    expect(parsed).toEqual({
      title: 'POKEMON EMER',
      gameCode: 'BPEE',
      makerCode: '01',
      hasRtc: true,
    });
  });

  it('returns hasRtc=false when SIIRTC_V marker is absent', () => {
    const rom = new Uint8Array(256);
    const enc = new TextEncoder();
    rom.set(enc.encode('MARIOKART'), 0xa0);
    rom.set(enc.encode('AMKJ'), 0xac);
    rom.set(enc.encode('01'), 0xb0);

    const parsed = parseGbaHeader(rom);
    expect(parsed.hasRtc).toBe(false);
    expect(parsed.title).toBe('MARIOKART');
  });

  it('produces deterministic SHA-256 and cross-device gameId regardless of filename', async () => {
    const rom = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const sha = await computeSha256(rom);
    expect(sha).toMatch(/^[0-9a-f]{64}$/);

    const id1 = buildGameId('POKEMON EMER', sha, 'Pokemon Emerald (USA).gba');
    const id2 = buildGameId('POKEMON EMER', sha, 'emerald_android.gba');
    expect(id1).toBe(id2);
    expect(id1).toBe(`POKEMON_EMER_${sha.slice(0, 8)}`);
  });
});
