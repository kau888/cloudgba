export interface ParsedGbaHeader {
  title: string;
  gameCode: string;
  makerCode: string;
  hasRtc: boolean;
}

const RTC_MARKER = 'SIIRTC_V';

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i++) {
    const code = bytes[i];
    if (code === 0) break;
    if (code >= 0x20 && code <= 0x7e) {
      out += String.fromCharCode(code);
    }
  }
  return out.trim();
}

function containsAsciiMarker(bytes: Uint8Array, marker: string): boolean {
  const mLen = marker.length;
  if (bytes.length < mLen) return false;
  const first = marker.charCodeAt(0);
  outer: for (let i = 0; i <= bytes.length - mLen; i++) {
    if (bytes[i] !== first) continue;
    for (let j = 1; j < mLen; j++) {
      if (bytes[i + j] !== marker.charCodeAt(j)) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Parses standard GBA cartridge header fields and checks for the SIIRTC_V RTC marker.
 */
export function parseGbaHeader(bytes: Uint8Array): ParsedGbaHeader {
  const rawTitle = bytes.length >= 0xac ? readAscii(bytes, 0xa0, 12) : '';
  const gameCode = bytes.length >= 0xb0 ? readAscii(bytes, 0xac, 4) : '';
  const makerCode = bytes.length >= 0xb2 ? readAscii(bytes, 0xb0, 2) : '';
  const hasRtc = containsAsciiMarker(bytes, RTC_MARKER);

  return {
    title: rawTitle || 'UNTITLED GBA',
    gameCode: gameCode || '0000',
    makerCode: makerCode || '00',
    hasRtc,
  };
}

/**
 * Computes lowercase hex SHA-256 of any byte buffer using Web Crypto.
 */
export async function computeSha256(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const view = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Builds a deterministic cross-device game identifier from title + short ROM SHA-256
 * so saves match across Windows and Android even when ROM filenames differ.
 */
export function buildGameId(title: string, sha256: string, fallbackFileName?: string): string {
  const base = (title && title !== 'UNTITLED GBA' ? title : fallbackFileName ?? 'GBA_GAME')
    .replace(/\.gba$/i, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const safeBase = base || 'GBA_GAME';
  return `${safeBase}_${sha256.slice(0, 8)}`;
}

export function stripExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx > 0 ? fileName.slice(0, idx) : fileName;
}
