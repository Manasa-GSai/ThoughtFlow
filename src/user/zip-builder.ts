/**
 * Lightweight in-memory ZIP builder using Node.js's built-in zlib module.
 *
 * Implements ZIP format (PKWARE spec) with DEFLATE compression. No external
 * dependencies — keeps the GDPR export self-contained. Only handles files
 * up to 4 GB (ZIP32); sufficient for our 10 K-record export requirement.
 */
import { deflateRawSync } from "node:zlib";

// Pre-compute CRC-32 lookup table (IEEE 802.3 polynomial 0xEDB88320)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
    }
    table[i] = c;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Returns the current date/time encoded in the DOS date and time format
 * used by ZIP local file headers.
 */
function dosDateTime(): { dosTime: number; dosDate: number } {
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    (Math.floor(now.getSeconds() / 2) & 0x1f);
  const dosDate =
    (((now.getFullYear() - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);
  return { dosTime, dosDate };
}

export interface ZipFile {
  name: string;
  content: string;
}

/**
 * Builds an in-memory ZIP archive from an array of text files.
 *
 * Each file is DEFLATE-compressed and given a proper local file header,
 * central directory entry, and end-of-central-directory record.
 *
 * @returns Buffer containing the complete ZIP file.
 */
export function buildZip(files: ZipFile[]): Buffer {
  const { dosTime, dosDate } = dosDateTime();

  interface Entry {
    nameBuffer: Buffer;
    raw: Buffer;
    compressed: Buffer;
    crc: number;
    localOffset: number;
  }

  const entries: Entry[] = [];
  const localParts: Buffer[] = [];
  let localOffset = 0;

  for (const file of files) {
    const nameBuffer = Buffer.from(file.name, "utf8");
    const raw = Buffer.from(file.content, "utf8");
    const compressed = deflateRawSync(raw, { level: 6 });
    const crc = crc32(raw);

    // Local file header (30 bytes fixed + variable filename)
    const localHeader = Buffer.alloc(30 + nameBuffer.length);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file signature
    localHeader.writeUInt16LE(20, 4);          // version needed (2.0)
    localHeader.writeUInt16LE(0, 6);           // general purpose flags
    localHeader.writeUInt16LE(8, 8);           // compression method: DEFLATED
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);          // extra field length
    nameBuffer.copy(localHeader, 30);

    entries.push({ nameBuffer, raw, compressed, crc, localOffset });
    localOffset += localHeader.length + compressed.length;
    localParts.push(localHeader, compressed);
  }

  // Central directory records
  const cdParts: Buffer[] = [];
  for (const entry of entries) {
    const cd = Buffer.alloc(46 + entry.nameBuffer.length);
    cd.writeUInt32LE(0x02014b50, 0); // central directory signature
    cd.writeUInt16LE(20, 4);          // version made by
    cd.writeUInt16LE(20, 6);          // version needed
    cd.writeUInt16LE(0, 8);           // flags
    cd.writeUInt16LE(8, 10);          // compression: DEFLATED
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(entry.crc, 16);
    cd.writeUInt32LE(entry.compressed.length, 20);
    cd.writeUInt32LE(entry.raw.length, 24);
    cd.writeUInt16LE(entry.nameBuffer.length, 28);
    cd.writeUInt16LE(0, 30); // extra field length
    cd.writeUInt16LE(0, 32); // file comment length
    cd.writeUInt16LE(0, 34); // disk number start
    cd.writeUInt16LE(0, 36); // internal file attributes
    cd.writeUInt32LE(0, 38); // external file attributes
    cd.writeUInt32LE(entry.localOffset, 42); // relative offset of local header
    entry.nameBuffer.copy(cd, 46);
    cdParts.push(cd);
  }

  const cdBuffer = Buffer.concat(cdParts);
  const cdOffset = localOffset;
  const cdSize = cdBuffer.length;

  // End of central directory record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4);          // disk number
  eocd.writeUInt16LE(0, 6);          // disk with CD start
  eocd.writeUInt16LE(entries.length, 8);  // entries on this disk
  eocd.writeUInt16LE(entries.length, 10); // total entries
  eocd.writeUInt32LE(cdSize, 12);         // size of CD
  eocd.writeUInt32LE(cdOffset, 16);       // offset of CD start
  eocd.writeUInt16LE(0, 20);             // ZIP comment length

  return Buffer.concat([...localParts, cdBuffer, eocd]);
}
