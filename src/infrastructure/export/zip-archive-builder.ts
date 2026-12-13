/**
 * Generador ZIP estándar 100 % TypeScript puro (método STORE = 0 + CRC-32 IEEE 802.3).
 * Compatible al 100 % con Cloudflare Workers (V8 isolate), sin dependencias nativas ni `node:fs`.
 * Genera archivos ZIP deterministas válidos con cabecera local (`PK\x03\x04`),
 * directorio central (`PK\x01\x02`) y fin de directorio central (`PK\x05\x06`).
 */

export interface ZipEntryInput {
  name: string;
  content: Uint8Array;
  /** Marca temporal UTC opcional para campos DOS date/time (por defecto 2026-01-01T00:00:00Z). */
  modifiedAtUtc?: string;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

/** Calcula CRC-32 IEEE 802.3 estándar sobre un `Uint8Array`. */
export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i] ?? 0;
    crc = (CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeDosDateTime(isoUtc?: string): { dosTime: number; dosDate: number } {
  const d = isoUtc ? new Date(isoUtc) : new Date(Date.UTC(2026, 0, 1, 0, 0, 0));
  const year = Math.min(2107, Math.max(1980, d.getUTCFullYear()));
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = Math.floor(d.getUTCSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Empaqueta una lista de ficheros en un archivo `.zip` binario estándar (STORE + UTF-8 flag bit 11).
 */
export class ZipArchiveBuilder {
  private readonly entries: ZipEntryInput[] = [];

  addFile(name: string, content: Uint8Array | string, modifiedAtUtc?: string): this {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    this.entries.push({
      name: name.replace(/^\/+/, ''),
      content: bytes,
      ...(modifiedAtUtc === undefined ? {} : { modifiedAtUtc }),
    });
    return this;
  }

  build(): Uint8Array {
    const encoder = new TextEncoder();
    const localParts: Uint8Array[] = [];
    const centralParts: Uint8Array[] = [];
    let offset = 0;

    for (const entry of this.entries) {
      const nameBytes = encoder.encode(entry.name);
      const dataBytes = entry.content;
      const crc = computeCrc32(dataBytes);
      const size = dataBytes.byteLength;
      const { dosTime, dosDate } = encodeDosDateTime(entry.modifiedAtUtc);

      // Local File Header (30 bytes + filename)
      const localHeader = new Uint8Array(30 + nameBytes.byteLength);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true); // PK\x03\x04
      lv.setUint16(4, 20, true); // Version needed (2.0)
      lv.setUint16(6, 0x0800, true); // General purpose bit flag: UTF-8 filename
      lv.setUint16(8, 0, true); // Compression method: 0 (STORE)
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true); // Compressed size
      lv.setUint32(22, size, true); // Uncompressed size
      lv.setUint16(26, nameBytes.byteLength, true);
      lv.setUint16(28, 0, true); // Extra field length
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, dataBytes);

      // Central Directory Header (46 bytes + filename)
      const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true); // PK\x01\x02
      cv.setUint16(4, 20, true); // Version made by
      cv.setUint16(6, 20, true); // Version needed
      cv.setUint16(8, 0x0800, true); // UTF-8 flag
      cv.setUint16(10, 0, true); // Method: STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.byteLength, true);
      cv.setUint16(30, 0, true); // Extra field length
      cv.setUint16(32, 0, true); // Comment length
      cv.setUint16(34, 0, true); // Disk number start
      cv.setUint16(36, 0, true); // Internal file attributes
      cv.setUint32(38, 0, true); // External file attributes
      cv.setUint32(42, offset, true); // Relative offset of local header
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.byteLength + dataBytes.byteLength;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const part of centralParts) centralSize += part.byteLength;

    // End of Central Directory Record (22 bytes)
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true); // PK\x05\x06
    ev.setUint16(4, 0, true); // Disk number
    ev.setUint16(6, 0, true); // Disk with central dir
    ev.setUint16(8, this.entries.length, true); // Entries on this disk
    ev.setUint16(10, this.entries.length, true); // Total entries
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralOffset, true);
    ev.setUint16(20, 0, true); // Comment length

    const totalSize = centralOffset + centralSize + eocd.byteLength;
    const output = new Uint8Array(totalSize);
    let cursor = 0;
    for (const part of localParts) {
      output.set(part, cursor);
      cursor += part.byteLength;
    }
    for (const part of centralParts) {
      output.set(part, cursor);
      cursor += part.byteLength;
    }
    output.set(eocd, cursor);
    return output;
  }
}

export function buildZipArchive(entries: readonly ZipEntryInput[]): Uint8Array {
  const builder = new ZipArchiveBuilder();
  for (const entry of entries) {
    builder.addFile(entry.name, entry.content, entry.modifiedAtUtc);
  }
  return builder.build();
}
