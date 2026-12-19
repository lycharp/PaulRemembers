/**
 * Keeping each device's photos, videos and recordings right (Version 6.5).
 * Runs after each sync; see src/mediaStore.ts for why.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { db, getSetting, setSetting, type Media } from '../db';
import { checkFile, fingerprint, getBlob, storePrepared, usesRawStorage } from '../mediaStore';
import { downloadFile, withoutSync, type OnProblem } from './sync';

/** Files fingerprinted per sync on a computer, and files checked per sync on any device. */
const ADD_PER_SYNC = 25;
const CHECK_PER_SYNC = 20;

/**
 * Computers only: give older files in your own journals a fingerprint, from
 * this computer's copy (computers keep files right). The change syncs as a
 * details-only update, so the file is not uploaded again. iPhone and iPad
 * never do this, because their copy might be the wrong photo.
 */
export async function addFingerprints(limit = ADD_PER_SYNC) {
  if (usesRawStorage()) return 0;
  const own = new Set((await db.journals.toArray()).filter((j) => !j.role || j.role === 'owner').map((j) => j.id));
  const ownEntries = new Set((await db.entries.toArray()).filter((e) => own.has(e.journalId)).map((e) => e.id));
  const todo: Media[] = [];
  await db.media
    .filter((m) => !m.hash && !!m.blob && m.blob.size > 0 && ownEntries.has(m.entryId))
    .until(() => todo.length >= limit)
    .each((m) => void todo.push(m));
  let added = 0;
  for (const m of todo) {
    const bytes = await m.blob.arrayBuffer().catch(() => null);
    if (!bytes?.byteLength) continue;
    const hash = await fingerprint(bytes);
    await db.media.update(m.id, { hash, size: bytes.byteLength });
    added++;
  }
  return added;
}

/**
 * Check a few files against their fingerprints, taking turns through all of
 * them over several syncs. A wrong one is fetched again from the account.
 */
export async function checkSome(limit = CHECK_PER_SYNC) {
  const from = (await getSetting<string>('photoCheckFrom')) ?? '';
  const batch = await db.media.where(':id').above(from).filter((m) => !!m.hash).limit(limit).toArray();
  for (const m of batch) await checkFile(m).catch(() => {});
  // Back to the start once the end is reached.
  await setSetting('photoCheckFrom', batch.length < limit ? '' : batch[batch.length - 1].id);
  return batch.length;
}

/**
 * Replace this device's wrong copy of a file with the account's. True when
 * the copy that arrived matches the fingerprint.
 */
export async function repairFile(sb: SupabaseClient, m: Media, onProblem: OnProblem): Promise<boolean> {
  const p = await downloadFile(sb, { id: m.id, entry_id: m.entryId, path: `${m.entryId}/${m.id}`, data: { ...strip(m), type: (await getBlob(m))?.type } }).catch(() => undefined);
  if (!p) {
    onProblem('photo_wrong', m.entryId, `A ${m.kind} on this device didn't match its fingerprint, and the account's copy couldn't be downloaded yet.`);
    return false;
  }
  if (p.row.hash !== m.hash) {
    onProblem('photo_wrong', m.entryId, `A ${m.kind} on this device didn't match its fingerprint, and neither did the account's copy. Left as it is.`);
    return false;
  }
  // Keep this device's details (caption, transcript…); only the file is replaced.
  await withoutSync(() => storePrepared([{ ...p, row: { ...m, ...p.row, ...detailsOf(m), blob: p.row.blob } }]));
  onProblem('photo_wrong', m.entryId, `A ${m.kind} on this device was the wrong file. Replaced with the account's copy.`);
  return true;
}

function strip(m: Media) {
  const { blob: _b, ...rest } = m;
  return rest as unknown as Record<string, unknown>;
}
function detailsOf(m: Media) {
  const { blob: _b, size: _s, hash: _h, ...rest } = m;
  return rest;
}
