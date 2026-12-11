import { isPngBytes } from './memoryScanner';

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const thumbnailCache = new Map<string, string>();

export function bytesToPngDataUrl(pngBytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < pngBytes.length; i += chunk) {
    const slice = pngBytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return `data:image/png;base64,${btoa(binary)}`;
}

/**
 * Removes mGBA private save-state chunks (`gbAs`, `gbAx`) from a PNG save state
 * while preserving the exact image chunks (`IHDR`, `IDAT`, `IEND`, etc.) intact.
 */
export function stripSaveStateChunksFromPng(pngBytes: Uint8Array): Uint8Array | null {
  if (!isPngBytes(pngBytes)) return null;

  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  const keptSlices: Uint8Array[] = [PNG_SIGNATURE];
  let hasIhdr = false;
  let hasIdat = false;
  let offset = 8;

  while (offset + 12 <= pngBytes.length) {
    const length = view.getUint32(offset, false);
    const totalChunkLen = 12 + length;
    if (offset + totalChunkLen > pngBytes.length) break;

    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7],
    );

    if (type !== 'gbAs' && type !== 'gbAx') {
      if (type === 'IHDR') hasIhdr = true;
      if (type === 'IDAT') hasIdat = true;
      keptSlices.push(pngBytes.subarray(offset, offset + totalChunkLen));
    }

    offset += totalChunkLen;
    if (type === 'IEND') break;
  }

  if (!hasIhdr || !hasIdat) return null;

  const totalSize = keptSlices.reduce((sum, s) => sum + s.length, 0);
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const s of keptSlices) {
    out.set(s, pos);
    pos += s.length;
  }
  return out;
}

/**
 * Resolves a displayable data URL thumbnail from a SaveStateRecord.
 * Extracts the embedded PNG image directly from mGBA's save state bytes so both
 * newly captured slots and Drive-synced / previously saved slots show real screenshots.
 */
export function resolveStateThumbnail(state: {
  data: Uint8Array;
  thumbnail?: string;
  sha256?: string;
}): string | undefined {
  if (state.sha256) {
    const cached = thumbnailCache.get(state.sha256);
    if (cached) return cached;
  }

  if (isPngBytes(state.data)) {
    const cleanPng = stripSaveStateChunksFromPng(state.data) ?? state.data;
    const url = bytesToPngDataUrl(cleanPng);
    if (state.sha256) {
      thumbnailCache.set(state.sha256, url);
    }
    return url;
  }

  return state.thumbnail;
}
