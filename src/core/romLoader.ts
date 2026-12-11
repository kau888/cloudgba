export interface ExtractedRomFile {
  fileName: string;
  bytes: Uint8Array;
}

const ZIP_LOCAL_SIG = 0x04034b50;
const ZIP_CENTRAL_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;

function isZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

/**
 * GBA ROMs always carry fixed value 0x96 at header offset 0xB2.
 * Used as a fallback when Android content providers strip the `.gba` extension.
 */
export function hasGbaHeaderSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 0xc0 && bytes[0xb2] === 0x96;
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const stream = new Blob([copy])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw') as TransformStream<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function findEocdOffset(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.length - 65_557);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === ZIP_EOCD_SIG) {
      return i;
    }
  }
  return -1;
}

function baseName(entryPath: string): string {
  const parts = entryPath.split(/[/\\]/);
  return parts[parts.length - 1] || entryPath;
}

export async function extractGbaRomsFromZip(
  zipBytes: Uint8Array,
  archiveName: string,
): Promise<ExtractedRomFile[]> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const eocdOffset = findEocdOffset(zipBytes);
  if (eocdOffset < 0) {
    throw new Error(`Invalid ZIP archive "${archiveName}".`);
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder();
  const results: ExtractedRomFile[] = [];

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries && cursor + 46 <= zipBytes.length; i++) {
    if (view.getUint32(cursor, true) !== ZIP_CENTRAL_SIG) {
      break;
    }

    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const fileNameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const entryName = decoder.decode(
      zipBytes.subarray(cursor + 46, cursor + 46 + fileNameLen),
    );
    cursor += 46 + fileNameLen + extraLen + commentLen;

    const isDirectory = entryName.endsWith('/');
    if (isDirectory || !/\.gba$/i.test(entryName)) {
      continue;
    }

    if ((flags & 0x01) !== 0) {
      throw new Error(`Encrypted ZIP entry "${entryName}" is not supported.`);
    }

    if (
      localHeaderOffset + 30 > zipBytes.length ||
      view.getUint32(localHeaderOffset, true) !== ZIP_LOCAL_SIG
    ) {
      throw new Error(`Corrupt ZIP entry "${entryName}".`);
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBytes.length) {
      throw new Error(`Truncated ZIP entry "${entryName}".`);
    }

    const payload = zipBytes.subarray(dataStart, dataEnd);
    let romBytes: Uint8Array;
    if (method === 0) {
      romBytes = payload.slice();
    } else if (method === 8) {
      romBytes = await inflateRaw(payload);
    } else {
      throw new Error(
        `Unsupported ZIP compression method (${method}) for "${entryName}". Extract the .gba file first.`,
      );
    }

    results.push({
      fileName: baseName(entryName),
      bytes: romBytes,
    });
  }

  if (results.length === 0) {
    throw new Error(`No .gba file found inside "${archiveName}".`);
  }
  return results;
}

/**
 * Loads one or more GBA ROM buffers from a picked `.gba`, `.zip`, or extensionless
 * Android content-provider file.
 */
export async function extractGbaRomsFromFile(file: File): Promise<ExtractedRomFile[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (isZipBytes(bytes) || /\.zip$/i.test(file.name)) {
    return extractGbaRomsFromZip(bytes, file.name);
  }

  if (/\.gba$/i.test(file.name)) {
    return [{ fileName: file.name, bytes }];
  }

  if (hasGbaHeaderSignature(bytes)) {
    const normalizedName = file.name.endsWith('.gba') ? file.name : `${file.name}.gba`;
    return [{ fileName: normalizedName, bytes }];
  }

  throw new Error(`"${file.name}" is not a valid .gba or .zip GBA ROM file.`);
}
