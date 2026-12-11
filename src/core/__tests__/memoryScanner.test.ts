import { describe, expect, it } from 'vitest';
import {
  crc32Bytes,
  deflateZlib,
  extractRamFromState,
  firstScan,
  GBA_EWRAM_BASE,
  GBA_IWRAM_BASE,
  MGBA_EWRAM_OFFSET,
  MGBA_IWRAM_OFFSET,
  MGBA_STATE_SIZE,
  nextScan,
  patchRamInState,
  readRamValue,
  writeValueToSlice,
} from '../memoryScanner';

function buildPngWithGbAs(rawState: Uint8Array, compressedGbAs: Uint8Array): Uint8Array {
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const makeChunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    out[4] = type.charCodeAt(0);
    out[5] = type.charCodeAt(1);
    out[6] = type.charCodeAt(2);
    out[7] = type.charCodeAt(3);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32Bytes(out.subarray(4, 8 + data.length)), false);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const c1 = makeChunk('IHDR', ihdr);
  const c2 = makeChunk('gbAs', compressedGbAs);
  const c3 = makeChunk('IEND', new Uint8Array(0));
  const full = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let pos = 0;
  for (const part of [sig, c1, c2, c3]) {
    full.set(part, pos);
    pos += part.length;
  }
  expect(rawState.length).toBe(MGBA_STATE_SIZE);
  return full;
}

describe('memoryScanner', () => {
  it('extracts EWRAM & IWRAM from raw 0x61000 mGBA state and scans 8/16/32-bit values', async () => {
    const state = new Uint8Array(MGBA_STATE_SIZE);
    writeValueToSlice(state, MGBA_EWRAM_OFFSET + 0x100, 'u16', 1234);
    writeValueToSlice(state, MGBA_IWRAM_OFFSET + 0x40, 'i32', -500);
    writeValueToSlice(state, MGBA_EWRAM_OFFSET + 0x200, 'u8', 42);

    const ram = await extractRamFromState(state);
    expect(ram.isPng).toBe(false);
    expect(readRamValue(ram, GBA_EWRAM_BASE + 0x100, 'u16')).toBe(1234);
    expect(readRamValue(ram, GBA_IWRAM_BASE + 0x40, 'i32')).toBe(-500);
    expect(readRamValue(ram, GBA_EWRAM_BASE + 0x200, 'u8')).toBe(42);

    const s1 = firstScan(ram, {
      region: 'all',
      dataType: 'u16',
      mode: 'exact',
      targetValue: 1234,
    });
    expect(s1.matches.map((m) => m.address)).toContain(GBA_EWRAM_BASE + 0x100);

    // Mutate state in-game and test nextScan filters
    const state2 = state.slice();
    writeValueToSlice(state2, MGBA_EWRAM_OFFSET + 0x100, 'u16', 1500);
    const ram2 = await extractRamFromState(state2);

    const inc = nextScan(ram2, s1, { mode: 'increased' });
    expect(inc.matches.map((m) => m.address)).toEqual([GBA_EWRAM_BASE + 0x100]);
    expect(inc.matches[0].value).toBe(1500);

    const dec = nextScan(ram2, inc, { mode: 'decreased' });
    expect(dec.matches).toHaveLength(0);

    const unch = nextScan(ram2, inc, { mode: 'unchanged' });
    expect(unch.matches.map((m) => m.address)).toEqual([GBA_EWRAM_BASE + 0x100]);
  });

  it('supports Unknown Initial scan followed by Changed and Exact filters', async () => {
    const state1 = new Uint8Array(MGBA_STATE_SIZE);
    writeValueToSlice(state1, MGBA_EWRAM_OFFSET + 0x80, 'u16', 100);
    const ram1 = await extractRamFromState(state1);

    const unknownSession = firstScan(ram1, {
      region: 'ewram',
      dataType: 'u16',
      mode: 'unknown',
    });
    expect(unknownSession.matches).toHaveLength(0);

    const state2 = state1.slice();
    writeValueToSlice(state2, MGBA_EWRAM_OFFSET + 0x80, 'u16', 85);
    const ram2 = await extractRamFromState(state2);

    const changed = nextScan(ram2, unknownSession, { mode: 'decreased' });
    expect(changed.matches).toHaveLength(1);
    expect(changed.matches[0].address).toBe(GBA_EWRAM_BASE + 0x80);
    expect(changed.matches[0].value).toBe(85);
  });

  it('round-trips PNG gbAs compressed save states when patching RAM values', async () => {
    const raw = new Uint8Array(MGBA_STATE_SIZE);
    writeValueToSlice(raw, MGBA_EWRAM_OFFSET + 0x50, 'u32', 500);
    const compressed = await deflateZlib(raw);
    const pngState = buildPngWithGbAs(raw, compressed);

    const extracted = await extractRamFromState(pngState);
    expect(extracted.isPng).toBe(true);
    expect(readRamValue(extracted, GBA_EWRAM_BASE + 0x50, 'u32')).toBe(500);

    const patchedPng = await patchRamInState(pngState, GBA_EWRAM_BASE + 0x50, 999999, 'u32');
    const reExtracted = await extractRamFromState(patchedPng);
    expect(readRamValue(reExtracted, GBA_EWRAM_BASE + 0x50, 'u32')).toBe(999999);
  });
});
