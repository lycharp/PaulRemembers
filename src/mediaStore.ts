/**
 * How photos, videos and recordings are kept on this device, and checking
 * that they are the right ones.
 *
 * - On iPhone and iPad, Safari sometimes handed back a different, older photo
 *   for a stored file (seen December 2026: an entry showed another entry's
 *   photo after the app was reopened, while the account had the right one).
 *   So there each file is kept as raw data in the "files" table instead of as
 *   a stored Blob. Computers keep the Blob in the media row as before.
 * - Every file gets a fingerprint (SHA-256) that syncs with its details. When a
 *   photo is shown, and for a small batch at each sync, the app checks its copy
 *   against the fingerprint and fetches the right one from the account if it
 *   doesn't match.
 */
import { db, type Media } from './db';

/** iPhone or iPad (iPadOS says it is a Mac, but has a touch screen). */
export const isIosDevice = () =>
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1));

/** Keep files as raw data in the files table (iPhone and iPad). */
let raw = isIosDevice();
/** For tests. */
export const setRawStorage = (on: boolean) => void (raw = on);
export const usesRawStorage = () => raw;

/** Fingerprint of some bytes: SHA-256 as hex. */
export async function fingerprint(bytes: ArrayBuffer): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The file of a media item, wherever it is kept. Undefined when this device doesn't have it. */
export async function getBlob(m: Media | undefined): Promise<Blob | undefined> {
  if (!m) return undefined;
  if (m.blob && m.blob.size > 0) return m.blob;
  const f = await db.files.get(m.id);
  return f ? new Blob([f.data], { type: f.type }) : undefined;
}

/** Whether this device has the file of each media id. */
export async function haveFiles(ids: string[]): Promise<Set<string>> {
  const rows = await db.media.bulkGet(ids);
  const have = new Set(rows.filter((m) => m?.blob && m.blob.size > 0).map((m) => m!.id));
  const stored = await db.files.bulkGet(ids.filter((id) => !have.has(id)));
  // Only the keys matter here, but bulkGet is the simple way to ask.
  stored.forEach((f) => f && f.data.byteLength > 0 && have.add(f.id));
  return have;
}

/**
 * Media this device should have the file of but doesn't: items whose file is
 * missing or empty, and items an entry lists that aren't here at all.
 */
export async function missingFileIds(): Promise<string[]> {
  const stored = new Set(await db.files.toCollection().primaryKeys());
  const rows = new Set<string>();
  const missing: string[] = [];
  await db.media.each((m) => {
    rows.add(m.id);
    if (!(m.blob && m.blob.size > 0) && !stored.has(m.id)) missing.push(m.id);
  });
  await db.entries.each((e) => {
    for (const id of e.mediaIds ?? []) if (!rows.has(id)) missing.push(id);
  });
  return [...new Set(missing)];
}

/** Size of a media item's file in bytes (0 when unknown). */
export const mediaSize = (m: Media) => m.size ?? m.blob?.size ?? 0;

/** A media item ready to store: bytes read, fingerprint and size filled in. */
export interface Prepared {
  row: Media;
  file?: { id: string; data: ArrayBuffer; type: string };
}

/**
 * Read the file and work out its fingerprint, before any database
 * transaction (reading a file can't happen inside one). The fingerprint is
 * always worked out from the bytes in hand.
 */
export async function prepare(m: Media): Promise<Prepared> {
  const blob = m.blob;
  if (!blob) return { row: m };
  const bytes = await blob.arrayBuffer();
  const hash = await fingerprint(bytes);
  const base = { ...m, size: bytes.byteLength, hash };
  if (!raw) return { row: base };
  const { blob: _b, ...rest } = base;
  return { row: rest as Media, file: { id: m.id, data: bytes, type: blob.type } };
}

export const prepareAll = (list: Media[]) => Promise.all(list.map(prepare));

/**
 * Store prepared media items. Must run inside a transaction that includes
 * db.media and db.files (or none). Replaces the item whole, like put().
 */
export async function storePrepared(list: Prepared[], how: 'put' | 'add' = 'put') {
  if (!list.length) return;
  const rows = list.map((p) => p.row);
  if (how === 'add') await db.media.bulkAdd(rows);
  else await db.media.bulkPut(rows);
  const files = list.flatMap((p) => (p.file ? [p.file] : []));
  if (files.length) await db.files.bulkPut(files);
}

/** Replace just the file of a media item that is already stored (such as a smaller copy of a video). */
export async function replaceFile(m: Media, blob: Blob) {
  const p = await prepare({ ...m, blob });
  await db.transaction('rw', db.media, db.files, async () => {
    if (p.file) {
      await db.files.put(p.file);
      await db.media.update(m.id, { size: p.row.size, hash: p.row.hash, blob: undefined as unknown as Blob });
    } else await db.media.update(m.id, { blob, size: p.row.size, hash: p.row.hash });
  });
}

/** Remove files whose media item is gone (deleting media leaves its file behind on iPhone/iPad). */
export async function sweepFiles() {
  const kept = new Set(await db.media.toCollection().primaryKeys());
  const stale = (await db.files.toCollection().primaryKeys()).filter((id) => !kept.has(id));
  if (stale.length) await db.files.bulkDelete(stale);
}

/**
 * iPhone/iPad: move files saved the old way (a Blob in the media row) into the
 * files table, a few at a time. Done once; later runs find nothing to move.
 * Runs without queueing uploads (only how the file is kept changes).
 */
export async function convertOldFiles(runQuietly: (fn: () => Promise<void>) => Promise<void>, onProgress?: (done: number, total: number) => void) {
  if (!raw) return 0;
  // Media rows are small once converted; the ones still holding a Blob are the ones to move.
  const ids: string[] = [];
  await db.media.each((m) => {
    if (m.blob) ids.push(m.id);
  });
  let done = 0;
  for (const id of ids) {
    const m = await db.media.get(id);
    if (m?.blob) {
      const bytes = m.blob.size ? await m.blob.arrayBuffer().catch(() => null) : null;
      // An unreadable file (an old Safari problem) is dropped here, so it downloads again from the account.
      await runQuietly(async () => {
        if (bytes?.byteLength) await db.files.put({ id, data: bytes, type: m.blob.type });
        // The fingerprint is not added here: this copy may be the wrong photo. Computers add fingerprints to older files.
        await db.media.update(id, { blob: undefined as unknown as Blob, size: bytes?.byteLength ?? 0 });
      });
    }
    onProgress?.(++done, ids.length);
  }
  return ids.length;
}

// ─── Checking files against their fingerprints ─────────────────────────────

/** Checked this session (each file once). */
const checked = new Set<string>();
/** Set by the cloud code: fetches the account's copy of a file, stores it, and reports. */
let repairer: ((m: Media) => Promise<boolean>) | undefined;
export const setRepairer = (fn: typeof repairer) => void (repairer = fn);
const repairing = new Map<string, Promise<boolean>>();

/**
 * Does this device's copy match the fingerprint? When it doesn't, fetch the
 * right one from the account (signed in only). Returns false only when the
 * copy is wrong and could not be fixed yet.
 */
export async function checkFile(m: Media): Promise<boolean> {
  if (!m.hash || checked.has(m.id)) return true;
  const blob = await getBlob(m);
  if (!blob) return true; // nothing here to check (it downloads as usual)
  const bytes = await blob.arrayBuffer().catch(() => null);
  if (bytes && bytes.byteLength && (await fingerprint(bytes)) === m.hash) {
    checked.add(m.id);
    return true;
  }
  if (!repairer) return false;
  if (!repairing.has(m.id)) repairing.set(m.id, repairer(m).finally(() => repairing.delete(m.id)));
  const ok = await repairing.get(m.id)!;
  // Once per session either way: a copy that couldn't be fixed now is tried again next time the app opens.
  checked.add(m.id);
  return ok;
}

/** Forget what was checked (after erasing, or in tests). */
export const forgetChecks = () => checked.clear();
