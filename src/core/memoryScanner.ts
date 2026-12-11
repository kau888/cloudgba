import type { MemoryDataType, MemoryRegion, MemoryScanMode } from '../types';

export const GBA_EWRAM_BASE = 0x02000000;
export const GBA_EWRAM_SIZE = 0x40000; // 256 KB
export const GBA_IWRAM_BASE = 0x03000000;
export const GBA_IWRAM_SIZE = 0x8000; // 32 KB

// Verified from thenick775/mgba include/mgba/internal/gba/serialize.h
export const MGBA_STATE_SIZE = 0x61000;
export const MGBA_IWRAM_OFFSET = 0x19000;
export const MGBA_EWRAM_OFFSET = 0x21000;

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

export interface ExtractedGbaRam {
  ewram: Uint8Array;
  iwram: Uint8Array;
  rawState: Uint8Array;
  isPng: boolean;
}

export interface ScanMatch {
  address: number;
  value: number;
  previousValue: number;
}

export interface ScanSession {
  dataType: MemoryDataType;
  region: MemoryRegion;
  matches: ScanMatch[];
  lastSnapshot?: {
    ewram: Uint8Array;
    iwram: Uint8Array;
  };
}

function makeCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

export function crc32Bytes(data: Uint8Array, initial = 0xffffffff): number {
  let c = initial >>> 0;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

async function runWebStream(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const input = new Blob([copy]).stream();
  const transformed = input.pipeThrough(stream as TransformStream<Uint8Array, Uint8Array>);
  const buf = await new Response(transformed).arrayBuffer();
  return new Uint8Array(buf);
}

export async function deflateZlib(bytes: Uint8Array): Promise<Uint8Array> {
  return runWebStream(bytes, new CompressionStream('deflate'));
}

export async function inflateZlib(bytes: Uint8Array): Promise<Uint8Array> {
  return runWebStream(bytes, new DecompressionStream('deflate'));
}

interface PngChunk {
  type: string;
  data: Uint8Array;
}

function parsePngChunks(png: Uint8Array): PngChunk[] {
  if (!isPngBytes(png)) {
    throw new Error('Not a valid PNG save state');
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: PngChunk[] = [];
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      png[offset + 4],
      png[offset + 5],
      png[offset + 6],
      png[offset + 7],
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > png.length) break;
    chunks.push({
      type,
      data: png.slice(dataStart, dataEnd),
    });
    offset = dataEnd + 4;
  }
  return chunks;
}

function encodePngChunks(chunks: PngChunk[]): Uint8Array {
  let totalSize = 8;
  for (const ch of chunks) {
    totalSize += 12 + ch.data.length;
  }
  const out = new Uint8Array(totalSize);
  out.set(PNG_SIGNATURE, 0);
  const view = new DataView(out.buffer);

  let offset = 8;
  for (const ch of chunks) {
    view.setUint32(offset, ch.data.length, false);
    out[offset + 4] = ch.type.charCodeAt(0);
    out[offset + 5] = ch.type.charCodeAt(1);
    out[offset + 6] = ch.type.charCodeAt(2);
    out[offset + 7] = ch.type.charCodeAt(3);
    out.set(ch.data, offset + 8);
    const crcInput = out.subarray(offset + 4, offset + 8 + ch.data.length);
    view.setUint32(offset + 8 + ch.data.length, crc32Bytes(crcInput), false);
    offset += 12 + ch.data.length;
  }
  return out;
}

/**
 * Extracts raw GBASerializedState + EWRAM/IWRAM slices from either a raw mGBA
 * state file (0x61000 bytes) or a PNG-wrapped state file (`gbAs` chunk).
 */
export async function extractRamFromState(stateBytes: Uint8Array): Promise<ExtractedGbaRam> {
  let rawState: Uint8Array;
  let isPng = false;

  if (isPngBytes(stateBytes)) {
    isPng = true;
    const chunks = parsePngChunks(stateBytes);
    const gbAs = chunks.find((c) => c.type === 'gbAs');
    if (!gbAs) {
      throw new Error('Save state PNG does not contain a gbAs state chunk');
    }
    rawState = await inflateZlib(gbAs.data);
  } else {
    rawState = stateBytes.slice();
  }

  if (rawState.length < MGBA_STATE_SIZE) {
    throw new Error(`Unexpected mGBA state size: ${rawState.length} bytes`);
  }

  return {
    iwram: rawState.slice(MGBA_IWRAM_OFFSET, MGBA_IWRAM_OFFSET + GBA_IWRAM_SIZE),
    ewram: rawState.slice(MGBA_EWRAM_OFFSET, MGBA_EWRAM_OFFSET + GBA_EWRAM_SIZE),
    rawState,
    isPng,
  };
}

export function getDataTypeSize(dataType: MemoryDataType): 1 | 2 | 4 {
  switch (dataType) {
    case 'u8':
    case 'i8':
      return 1;
    case 'u16':
    case 'i16':
      return 2;
    case 'u32':
    case 'i32':
      return 4;
  }
}

export function isSignedType(dataType: MemoryDataType): boolean {
  return dataType === 'i8' || dataType === 'i16' || dataType === 'i32';
}

export function readValueFromSlice(
  bytes: Uint8Array,
  offset: number,
  dataType: MemoryDataType,
): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  switch (dataType) {
    case 'u8':
      return view.getUint8(offset);
    case 'i8':
      return view.getInt8(offset);
    case 'u16':
      return view.getUint16(offset, true);
    case 'i16':
      return view.getInt16(offset, true);
    case 'u32':
      return view.getUint32(offset, true);
    case 'i32':
      return view.getInt32(offset, true);
  }
}

export function writeValueToSlice(
  bytes: Uint8Array,
  offset: number,
  dataType: MemoryDataType,
  value: number,
): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  switch (dataType) {
    case 'u8':
      view.setUint8(offset, value & 0xff);
      break;
    case 'i8':
      view.setInt8(offset, value);
      break;
    case 'u16':
      view.setUint16(offset, value & 0xffff, true);
      break;
    case 'i16':
      view.setInt16(offset, value, true);
      break;
    case 'u32':
      view.setUint32(offset, value >>> 0, true);
      break;
    case 'i32':
      view.setInt32(offset, value | 0, true);
      break;
  }
}

export function resolveGbaAddress(
  gbaAddress: number,
): { region: 'ewram' | 'iwram'; sliceOffset: number; stateOffset: number } | null {
  const addr = gbaAddress >>> 0;
  if (addr >= GBA_EWRAM_BASE && addr < GBA_EWRAM_BASE + GBA_EWRAM_SIZE) {
    const sliceOffset = addr - GBA_EWRAM_BASE;
    return {
      region: 'ewram',
      sliceOffset,
      stateOffset: MGBA_EWRAM_OFFSET + sliceOffset,
    };
  }
  if (addr >= GBA_IWRAM_BASE && addr < GBA_IWRAM_BASE + GBA_IWRAM_SIZE) {
    const sliceOffset = addr - GBA_IWRAM_BASE;
    return {
      region: 'iwram',
      sliceOffset,
      stateOffset: MGBA_IWRAM_OFFSET + sliceOffset,
    };
  }
  return null;
}

export function readRamValue(
  ram: Pick<ExtractedGbaRam, 'ewram' | 'iwram'>,
  gbaAddress: number,
  dataType: MemoryDataType,
): number | null {
  const loc = resolveGbaAddress(gbaAddress);
  if (!loc) return null;
  const slice = loc.region === 'ewram' ? ram.ewram : ram.iwram;
  const size = getDataTypeSize(dataType);
  if (loc.sliceOffset + size > slice.length) return null;
  return readValueFromSlice(slice, loc.sliceOffset, dataType);
}

/**
 * Patches a single GBA RAM address inside a save state (raw or PNG `gbAs` wrapped)
 * and returns updated save state bytes ready to pass back to mGBA.
 */
export async function patchRamInState(
  stateBytes: Uint8Array,
  gbaAddress: number,
  value: number,
  dataType: MemoryDataType,
): Promise<Uint8Array> {
  const loc = resolveGbaAddress(gbaAddress);
  if (!loc) {
    throw new Error(`Address 0x${gbaAddress.toString(16)} is outside EWRAM/IWRAM`);
  }
  const size = getDataTypeSize(dataType);

  if (isPngBytes(stateBytes)) {
    const chunks = parsePngChunks(stateBytes);
    const gbAsIdx = chunks.findIndex((c) => c.type === 'gbAs');
    if (gbAsIdx < 0) {
      throw new Error('Save state PNG does not contain a gbAs chunk');
    }
    const rawState = await inflateZlib(chunks[gbAsIdx].data);
    if (loc.stateOffset + size > rawState.length) {
      throw new Error('Patched address exceeds save state bounds');
    }
    writeValueToSlice(rawState, loc.stateOffset, dataType, value);
    chunks[gbAsIdx] = {
      type: 'gbAs',
      data: await deflateZlib(rawState),
    };
    return encodePngChunks(chunks);
  }

  const next = stateBytes.slice();
  if (loc.stateOffset + size > next.length) {
    throw new Error('Patched address exceeds save state bounds');
  }
  writeValueToSlice(next, loc.stateOffset, dataType, value);
  return next;
}

/**
 * Performs an initial scan over EWRAM/IWRAM for an exact value or captures
 * an unknown initial snapshot for subsequent relative scans.
 */
export function firstScan(
  ram: Pick<ExtractedGbaRam, 'ewram' | 'iwram'>,
  options: {
    region: MemoryRegion;
    dataType: MemoryDataType;
    mode: 'exact' | 'unknown';
    targetValue?: number;
  },
): ScanSession {
  const { region, dataType, mode, targetValue = 0 } = options;
  const stride = getDataTypeSize(dataType);
  const matches: ScanMatch[] = [];

  if (mode === 'exact') {
    const scanSlice = (base: number, slice: Uint8Array) => {
      for (let off = 0; off + stride <= slice.length; off += stride) {
        const val = readValueFromSlice(slice, off, dataType);
        if (val === targetValue) {
          matches.push({
            address: base + off,
            value: val,
            previousValue: val,
          });
        }
      }
    };

    if (region === 'all' || region === 'ewram') {
      scanSlice(GBA_EWRAM_BASE, ram.ewram);
    }
    if (region === 'all' || region === 'iwram') {
      scanSlice(GBA_IWRAM_BASE, ram.iwram);
    }
  }

  return {
    dataType,
    region,
    matches,
    lastSnapshot: {
      ewram: ram.ewram.slice(),
      iwram: ram.iwram.slice(),
    },
  };
}

/**
 * Filters an existing ScanSession (including from an Unknown Initial snapshot)
 * against a fresh RAM snapshot.
 */
export function nextScan(
  ram: Pick<ExtractedGbaRam, 'ewram' | 'iwram'>,
  session: ScanSession,
  options: {
    mode: MemoryScanMode;
    targetValue?: number;
  },
): ScanSession {
  const { mode, targetValue = 0 } = options;
  const { dataType, region } = session;
  const stride = getDataTypeSize(dataType);
  const matches: ScanMatch[] = [];

  const checkCondition = (curr: number, prev: number): boolean => {
    switch (mode) {
      case 'exact':
        return curr === targetValue;
      case 'increased':
        return curr > prev;
      case 'decreased':
        return curr < prev;
      case 'changed':
        return curr !== prev;
      case 'unchanged':
        return curr === prev;
      case 'greater':
        return curr > targetValue;
      case 'less':
        return curr < targetValue;
      case 'unknown':
        return true;
    }
  };

  if (session.matches.length === 0 && session.lastSnapshot) {
    const scanFromSnapshot = (
      base: number,
      currSlice: Uint8Array,
      prevSlice: Uint8Array,
    ) => {
      for (let off = 0; off + stride <= currSlice.length; off += stride) {
        const curr = readValueFromSlice(currSlice, off, dataType);
        const prev = readValueFromSlice(prevSlice, off, dataType);
        if (checkCondition(curr, prev)) {
          matches.push({
            address: base + off,
            value: curr,
            previousValue: prev,
          });
        }
      }
    };

    if (region === 'all' || region === 'ewram') {
      scanFromSnapshot(GBA_EWRAM_BASE, ram.ewram, session.lastSnapshot.ewram);
    }
    if (region === 'all' || region === 'iwram') {
      scanFromSnapshot(GBA_IWRAM_BASE, ram.iwram, session.lastSnapshot.iwram);
    }
  } else {
    for (const m of session.matches) {
      const curr = readRamValue(ram, m.address, dataType);
      if (curr === null) continue;
      if (checkCondition(curr, m.value)) {
        matches.push({
          address: m.address,
          value: curr,
          previousValue: m.value,
        });
      }
    }
  }

  return {
    dataType,
    region,
    matches,
    lastSnapshot: {
      ewram: ram.ewram.slice(),
      iwram: ram.iwram.slice(),
    },
  };
}

export function formatHexAddress(address: number): string {
  return '0x' + (address >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function formatMemoryValue(
  value: number,
  dataType: MemoryDataType,
  hex: boolean,
): string {
  if (!hex) return String(value);
  const width = getDataTypeSize(dataType) * 2;
  const unsigned =
    dataType === 'u8' || dataType === 'i8'
      ? value & 0xff
      : dataType === 'u16' || dataType === 'i16'
        ? value & 0xffff
        : value >>> 0;
  return '0x' + unsigned.toString(16).toUpperCase().padStart(width, '0');
}

export function parseMemoryInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = /^0x/i.test(trimmed) ? Number.parseInt(trimmed, 16) : Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return Math.trunc(parsed);
}
