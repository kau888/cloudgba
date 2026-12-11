import { describe, expect, it } from 'vitest';
import { crc32Bytes } from '../memoryScanner';
import {
  resolveStateThumbnail,
  stripSaveStateChunksFromPng,
} from '../stateThumbnail';

function makeChunk(type: string, data: Uint8Array): Uint8Array {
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
}

function makeFakeMgbaPngState(): Uint8Array {
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = makeChunk('IHDR', new Uint8Array(13));
  const idat = makeChunk('IDAT', new Uint8Array([1, 2, 3, 4]));
  const gbAs = makeChunk('gbAs', new Uint8Array([9, 9, 9, 9, 9]));
  const gbAx = makeChunk('gbAx', new Uint8Array([7, 7]));
  const iend = makeChunk('IEND', new Uint8Array(0));

  const parts = [sig, ihdr, idat, gbAs, gbAx, iend];
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

describe('stateThumbnail', () => {
  it('strips gbAs and gbAx chunks from mGBA PNG save states while keeping image chunks', () => {
    const statePng = makeFakeMgbaPngState();
    const stripped = stripSaveStateChunksFromPng(statePng);
    expect(stripped).not.toBeNull();
    expect(stripped!.length).toBeLessThan(statePng.length);

    const ascii = new TextDecoder('latin1').decode(stripped!);
    expect(ascii).toContain('IHDR');
    expect(ascii).toContain('IDAT');
    expect(ascii).toContain('IEND');
    expect(ascii).not.toContain('gbAs');
    expect(ascii).not.toContain('gbAx');
  });

  it('extracts PNG thumbnail from save state bytes even when stored thumbnail is blank', () => {
    const statePng = makeFakeMgbaPngState();
    const url = resolveStateThumbnail({
      data: statePng,
      thumbnail: 'data:image/png;base64,STALE_BLANK',
      sha256: 'abc123',
    });
    expect(url).toMatch(/^data:image\/png;base64,/);
    expect(url).not.toContain('STALE_BLANK');
  });

  it('falls back to stored thumbnail when state bytes are raw (non-PNG)', () => {
    const rawState = new Uint8Array([0x07, 0x00, 0x00, 0x01]);
    const url = resolveStateThumbnail({
      data: rawState,
      thumbnail: 'data:image/png;base64,FALLBACK',
    });
    expect(url).toBe('data:image/png;base64,FALLBACK');
  });
});
