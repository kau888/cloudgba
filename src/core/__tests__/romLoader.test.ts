import { describe, expect, it } from 'vitest';
import { extractGbaRomsFromFile } from '../romLoader';

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw') as TransformStream<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function buildZip(
  entries: Array<{ name: string; data: Uint8Array; method: 0 | 8 }>,
): Promise<Uint8Array> {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  const encoder = new TextEncoder();
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const payload = entry.method === 8 ? await deflateRaw(entry.data) : entry.data;

    const local = new Uint8Array(30 + nameBytes.length + payload.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, entry.method, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, entry.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(payload, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, entry.method, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, entry.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function makeFakeGbaRom(title = 'TESTGAME'): Uint8Array {
  const bytes = new Uint8Array(256);
  bytes.set(new TextEncoder().encode(title), 0xa0);
  bytes[0xb2] = 0x96;
  return bytes;
}

function makeFile(bytes: Uint8Array, name: string): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return {
    name,
    size: copy.length,
    type: '',
    lastModified: Date.now(),
    arrayBuffer: async () => copy.buffer,
  } as unknown as File;
}

describe('romLoader', () => {
  it('loads a standard .gba file directly', async () => {
    const rom = makeFakeGbaRom('MINISH');
    const extracted = await extractGbaRomsFromFile(makeFile(rom, 'Minish.gba'));
    expect(extracted).toHaveLength(1);
    expect(extracted[0].fileName).toBe('Minish.gba');
    expect(extracted[0].bytes).toEqual(rom);
  });

  it('accepts an extensionless file when GBA fixed header byte 0x96 is present (Android content URI)', async () => {
    const rom = makeFakeGbaRom('EMERALD');
    const extracted = await extractGbaRomsFromFile(makeFile(rom, 'document_1234'));
    expect(extracted).toHaveLength(1);
    expect(extracted[0].fileName).toBe('document_1234.gba');
    expect(extracted[0].bytes).toEqual(rom);
  });

  it('extracts .gba ROMs from both Stored (method 0) and Deflated (method 8) .zip archives', async () => {
    const rom1 = makeFakeGbaRom('STORED');
    const rom2 = makeFakeGbaRom('DEFLATED');
    const zip = await buildZip([
      { name: 'readme.txt', data: new TextEncoder().encode('hello'), method: 0 },
      { name: 'roms/Stored.gba', data: rom1, method: 0 },
      { name: 'roms/Deflated.gba', data: rom2, method: 8 },
    ]);

    const extracted = await extractGbaRomsFromFile(makeFile(zip, 'roms.zip'));
    expect(extracted).toHaveLength(2);
    expect(extracted[0].fileName).toBe('Stored.gba');
    expect(extracted[0].bytes).toEqual(rom1);
    expect(extracted[1].fileName).toBe('Deflated.gba');
    expect(extracted[1].bytes).toEqual(rom2);
  });

  it('throws a clear error for non-GBA files and empty .zip archives', async () => {
    await expect(
      extractGbaRomsFromFile(makeFile(new Uint8Array([1, 2, 3]), 'notes.txt')),
    ).rejects.toThrow('not a valid .gba or .zip GBA ROM file');

    const emptyZip = await buildZip([
      { name: 'readme.txt', data: new TextEncoder().encode('no rom'), method: 0 },
    ]);
    await expect(
      extractGbaRomsFromFile(makeFile(emptyZip, 'empty.zip')),
    ).rejects.toThrow('No .gba file found inside "empty.zip"');
  });
});
