/**
 * A small .zip writer and reader that never holds the photos and videos in
 * memory all at once. iPhone gives a web page little memory, and the old way
 * (JSZip) loaded every photo and video together, so a big journal crashed the
 * page while it made or restored a backup.
 *
 * Writing: files are stored as they are (photos and videos are already
 * compressed, and JSZip stored them the same way). Each file is read in small
 * pieces only to work out its checksum. The finished .zip is a Blob made of
 * the original Blobs plus small headers, so the browser can keep the data on
 * disk instead of in memory.
 *
 * Reading: only the list at the end of the file is read; each file inside is
 * a slice of the backup file. Older backups made by JSZip read the same way.
 */

const CHUNK = 4 * 1024 * 1024;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

async function crc32(blob: Blob, onBytes?: (n: number) => void): Promise<number> {
  let c = 0xffffffff;
  for (let at = 0; at < blob.size; at += CHUNK) {
    const bytes = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer());
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    onBytes?.(bytes.length);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d: Date) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export interface ZipInput {
  name: string;
  data: Blob;
}

/** How far along: bytes read so far out of all of them. */
export type Progress = (done: number, total: number) => void;

/** Make a .zip from these files, using little memory. */
export async function makeZip(files: ZipInput[], onProgress?: Progress, when = new Date()): Promise<Blob> {
  const total = files.reduce((n, f) => n + f.data.size, 0);
  let done = 0;
  onProgress?.(0, total);
  const { time, date } = dosTime(when);
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const f of files) {
    const name = new Uint8Array(enc.encode(f.name));
    const size = f.data.size;
    const crc = await crc32(f.data, (n) => onProgress?.((done += n), total));
    if (offset + 30 + name.length + size > 0xfffffffe) throw new Error('This backup is over 4 GB, which is too big for one file. Back up one journal at a time instead.');
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // names are UTF-8
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // made by
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    central.push(cen);
    parts.push(local, f.data);
    offset += local.length + size;
  }
  if (files.length > 0xffff) throw new Error('This backup has too many photos and videos for one file. Back up one journal at a time instead.');
  const cenSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cenSize, true);
  ev.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

interface ZipEntry {
  method: number;
  compressedSize: number;
  size: number;
  headerAt: number;
}

export interface ZipReader {
  names: string[];
  has(name: string): boolean;
  blob(name: string, type?: string): Promise<Blob | null>;
  text(name: string): Promise<string | null>;
}

const bytesOf = async (file: Blob, from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());

/**
 * Open a .zip without loading it into memory. Throws if it isn't a .zip this
 * reader understands (the caller can then try JSZip).
 */
export async function openZip(file: Blob): Promise<ZipReader> {
  // The end record is in the last 22 bytes, plus up to 64 KB of comment.
  const tailFrom = Math.max(0, file.size - 22 - 0xffff);
  const tail = await bytesOf(file, tailFrom, file.size);
  let endAt = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      endAt = i;
      break;
    }
  }
  if (endAt < 0) throw new Error('not a zip');
  const count = tail.getUint16(endAt + 10, true);
  const cenSize = tail.getUint32(endAt + 12, true);
  const cenAt = tail.getUint32(endAt + 16, true);
  if (cenAt === 0xffffffff || count === 0xffff) throw new Error('zip64 not supported');
  const cen = await bytesOf(file, cenAt, cenAt + cenSize);
  const dec = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cen.getUint32(p, true) !== 0x02014b50) throw new Error('bad zip directory');
    const method = cen.getUint16(p + 10, true);
    const compressedSize = cen.getUint32(p + 20, true);
    const size = cen.getUint32(p + 24, true);
    const nameLen = cen.getUint16(p + 28, true);
    const extraLen = cen.getUint16(p + 30, true);
    const commentLen = cen.getUint16(p + 32, true);
    const headerAt = cen.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cen.buffer, cen.byteOffset + p + 46, nameLen));
    if (!name.endsWith('/')) entries.set(name, { method, compressedSize, size, headerAt });
    p += 46 + nameLen + extraLen + commentLen;
  }

  const blob = async (name: string, type = ''): Promise<Blob | null> => {
    const e = entries.get(name);
    if (!e) return null;
    const head = await bytesOf(file, e.headerAt, e.headerAt + 30);
    if (head.getUint32(0, true) !== 0x04034b50) throw new Error('bad zip entry');
    const start = e.headerAt + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const raw = file.slice(start, start + e.compressedSize);
    if (e.method === 0) return new Blob([raw], { type });
    if (e.method === 8 && typeof DecompressionStream !== 'undefined') {
      const out = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      return new Blob([out], { type });
    }
    throw new Error('unsupported zip compression');
  };

  return {
    names: [...entries.keys()],
    has: (name) => entries.has(name),
    blob,
    text: async (name) => {
      const b = await blob(name);
      return b ? b.text() : null;
    },
  };
}
