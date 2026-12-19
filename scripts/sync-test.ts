/**
 * Sync smoke test against an in-memory stand-in for Supabase.
 * Run: npx tsx scripts/sync-test.ts
 */
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import Dexie from 'dexie';
(Dexie as any).debug = true;
process.on('uncaughtException', (e: any) => { console.log('UNCAUGHT', e.stack, e._stack); process.exit(1); });

type Row = Record<string, any>;
const tables: Record<string, Row[]> = { journals: [], entries: [], media: [], journal_members: [] };
const files = new Map<string, Blob>();
let clock = 0;
const stamp = () => new Date(Date.UTC(2026, 0, 1) + ++clock * 1000).toISOString();
const ME = { id: 'u1', email: 'paul@x.com' };
let refuseNext = false;
let contributorsColumn = true;
let asUser = ME.id;

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let range: [number, number] | null = null;
  let op: { kind: 'select' } | { kind: 'update'; patch: Row } = { kind: 'select' };
  const run = () => {
    if (op.kind === 'update') {
      const patch = op.patch;
      tables[table].filter((r) => filters.every((f) => f(r))).forEach((r) => Object.assign(r, structuredClone(patch), { synced_at: stamp() }));
      return { data: null, error: null };
    }
    let rows = tables[table].filter((r) => filters.every((f) => f(r))).map((r) => structuredClone(r));
    rows.sort((a, b) => (a.synced_at ?? '').localeCompare(b.synced_at ?? '') || String(a.id).localeCompare(String(b.id)));
    if (range) rows = rows.slice(range[0], range[1] + 1);
    return { data: rows, error: null };
  };
  const b: any = {
    select: () => b,
    order: () => b,
    range: (f: number, t: number) => ((range = [f, t]), b),
    gt: (c: string, v: any) => (filters.push((r) => r[c] > v), b),
    eq: (c: string, v: any) => (filters.push((r) => r[c] === v), b),
    in: (c: string, v: any[]) => (filters.push((r) => v.includes(r[c])), b),
    update: (patch: Row) => ((op = { kind: 'update', patch }), b),
    upsert: (row: Row) => {
      if (refuseNext) {
        refuseNext = false;
        const r = Promise.resolve({ data: null, error: { code: '42501', message: 'new row violates row-level security policy for table "' + table + '"' } });
        return Object.assign(r, { select: () => r });
      }
      if (table === 'entries' && 'contributors' in row && !contributorsColumn) {
        const r = Promise.resolve({ data: null, error: { code: 'PGRST204', message: "Could not find the 'contributors' column of 'entries' in the schema cache" } });
        return Object.assign(r, { select: () => r });
      }
      const ex = tables[table].find((r) => r.id === row.id);
      const owner = table === 'journals' ? { owner_id: ME.id, owner_email: ME.email } : {};
      // Like the server's "contributors" trigger: the list is kept by the server, and whoever changes the text joins it.
      const copy = structuredClone(row);
      if (table === 'entries' && contributorsColumn) {
        const strip = (d: Row = {}) => JSON.stringify({ ...d, bookmarked: undefined, updatedAt: undefined });
        const list: string[] = ex ? [...(ex.contributors ?? [])] : [...(copy.contributors ?? [])];
        if ((!ex || strip(ex.data) !== strip(copy.data)) && !list.includes(asUser)) list.push(asUser);
        copy.contributors = list;
      }
      if (ex) Object.assign(ex, copy, { synced_at: stamp() });
      else tables[table].push({ ...owner, ...copy, synced_at: stamp() });
      const saved = ex ?? tables[table][tables[table].length - 1];
      const r = Promise.resolve({ data: null, error: null });
      return Object.assign(r, { select: () => Promise.resolve({ data: [structuredClone(saved)], error: null }) });
    },
    then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
  };
  return b;
}
const sb: any = {
  from: query,
  storage: {
    from: () => ({
      upload: async (p: string, blob: Blob) => (files.set(p, blob), { error: null }),
      download: async (p: string) => (files.has(p) ? { data: files.get(p), error: null } : { data: null, error: { message: 'nf' } }),
      remove: async (ps: string[]) => (ps.forEach((p) => files.delete(p)), { error: null }),
    }),
  },
};

const { db } = await import('../src/db');
const sync = await import('../src/cloud/sync');
const settle = () => new Promise((r) => setTimeout(r, 50));
sync.trackChanges();
// Start without the default journal a fresh install creates.
await sync.withoutSync(async () => { await db.journals.clear(); });
await settle();
await sync.resetSync();

// Device A has a journal before signing in.
await db.journals.put({ id: 'jA', name: 'Journal', createdAt: 1, updatedAt: 1 });
await db.entries.put({ id: 'e1', journalId: 'jA', date: 100, title: 'Hello', body: 'b', bookmarked: false, mediaIds: ['m1'], createdAt: 1, updatedAt: 1 });
await db.media.put({ id: 'm1', entryId: 'e1', kind: 'photo', blob: new Blob(['img'], { type: 'image/jpeg' }) });
await settle();
assert.equal(await sync.pendingCount(), 3, 'local writes are queued');

await sync.linkDevice(sb, ME);
await sync.push(sb, ME.id);
assert.equal(await sync.pendingCount(), 0);
assert.equal(tables.journals.length, 1);
assert.equal(tables.entries[0].journal_id, 'jA');
assert.equal(tables.media[0].path, 'e1/m1');
assert.ok(files.has('e1/m1'));
// The upload carries a fingerprint of exactly what was uploaded (Version 6.5).
const store = await import('../src/mediaStore');
assert.equal(tables.media[0].data.hash, await store.fingerprint(await new Blob(['img']).arrayBuffer()), 'fingerprint goes with the photo');
assert.equal((await db.media.get('m1'))!.hash, tables.media[0].data.hash, 'and is kept here too');

// Pulling our own changes back must not queue anything or re-download.
await sync.pull(sb, ME);
await settle();
assert.equal(await sync.pendingCount(), 0, 'pull does not echo');

// Edit locally → queued → pushed.
await db.entries.update('e1', { title: 'Hello!', updatedAt: 5 });
await settle();
assert.equal(await sync.pendingCount(), 1);
await sync.push(sb, ME.id);
assert.equal(tables.entries[0].data.title, 'Hello!');

// Another device edits e1 and adds e2; we pull.
Object.assign(tables.entries[0], { data: { ...tables.entries[0].data, title: 'From phone' }, updated_at: 10, synced_at: stamp() });
tables.entries.push({ id: 'e2', journal_id: 'jA', data: { id: 'e2', journalId: 'jA', date: 200, title: 'Phone entry', body: '', bookmarked: false, mediaIds: [], createdAt: 9, updatedAt: 9 }, updated_at: 9, deleted: false, synced_at: stamp() });
await sync.pull(sb, ME);
await settle();
assert.equal((await db.entries.get('e1'))!.title, 'From phone');
assert.equal(await db.entries.count(), 2);
assert.equal(await sync.pendingCount(), 0);

// Delete locally → tombstone on server. The file stays in storage so the
// delete can be undone (Recently deleted); the nightly job removes it later.
await db.transaction('rw', db.entries, db.media, async () => {
  await db.media.where('entryId').equals('e1').delete();
  await db.entries.delete('e1');
});
await settle();
await sync.push(sb, ME.id);
assert.equal(tables.entries.find((r) => r.id === 'e1')!.deleted, true);
assert.equal(files.has('e1/m1'), true, 'file kept for Recently deleted');

// Remote delete of e2 reaches us.
Object.assign(tables.entries.find((r) => r.id === 'e2')!, { deleted: true, data: {}, updated_at: 20, synced_at: stamp() });
await sync.pull(sb, ME);
assert.equal(await db.entries.count(), 0);

// A fresh device: same Apple export imported locally (different ids), then sign in → no duplicates.
tables.entries.push({ id: 'e3', journal_id: 'jA', data: { id: 'e3', journalId: 'jA', date: 300, title: 'Trip', body: '', bookmarked: false, mediaIds: ['m3'], createdAt: 1, updatedAt: 1 }, updated_at: 1, deleted: false, synced_at: stamp() });
tables.media.push({ id: 'm3', entry_id: 'e3', data: { id: 'm3', entryId: 'e3', kind: 'photo', type: 'image/jpeg' }, path: 'e3/m3', updated_at: 1, deleted: false, synced_at: stamp() });
files.set('e3/m3', new Blob(['trip'], { type: 'image/jpeg' }));
await sync.withoutSync(async () => {
  await Promise.all([db.journals.clear(), db.entries.clear(), db.media.clear()]);
});
await sync.resetSync();
await db.journals.put({ id: 'jB', name: 'journal', createdAt: 1, updatedAt: 1 });
await db.entries.put({ id: 'x3', journalId: 'jB', date: 300, title: 'Trip', body: '', bookmarked: false, mediaIds: [], createdAt: 1, updatedAt: 1 });
await db.entries.put({ id: 'x4', journalId: 'jB', date: 400, title: 'Only here', body: '', bookmarked: false, mediaIds: [], createdAt: 1, updatedAt: 1 });
await settle();
await sync.linkDevice(sb, ME);
await sync.push(sb, ME.id);
const ids = (await db.entries.toArray()).map((e) => `${e.id}:${e.journalId}`).sort();
assert.deepEqual(ids, ['e3:jA', 'x4:jA'], 'duplicate dropped, journals merged');
assert.equal(await db.journals.count(), 1);
assert.equal(await (await db.media.get('m3'))!.blob.text(), 'trip');
assert.equal(tables.entries.find((r) => r.id === 'x4')!.journal_id, 'jA');
assert.equal(tables.journals.length, 1);

// Erasing the device does not delete anything in the account.
await sync.withoutSync(async () => {
  await db.entries.clear();
});
await settle();
assert.equal(await sync.pendingCount(), 0);

// A friend shares their journal with us as a viewer.
tables.journals.push({ id: 'jF', owner_id: 'u2', owner_email: 'friend@x.com', data: { id: 'jF', name: 'Family', createdAt: 1, updatedAt: 1 }, updated_at: 1, deleted: false, synced_at: stamp() });
tables.entries.push({ id: 'f1', journal_id: 'jF', data: { id: 'f1', journalId: 'jF', date: 500, title: 'Old', body: '', bookmarked: false, mediaIds: [], createdAt: 1, updatedAt: 1 }, updated_at: 1, deleted: false, synced_at: '2025-01-01T00:00:00Z' });
tables.journal_members.push({ journal_id: 'jF', email: 'paul@x.com', role: 'viewer' });
await sync.pull(sb, ME);
assert.equal((await db.journals.get('jF'))!.role, 'viewer');
assert.ok(await db.entries.get('f1'), 'older entries of a newly shared journal arrive');
await db.entries.update('f1', { bookmarked: true, updatedAt: 99 });
await settle();
await sync.push(sb, ME.id);
assert.equal(tables.entries.find((r) => r.id === 'f1')!.updated_at, 1, 'viewer edits are not uploaded');
// Access removed → journal disappears here.
tables.journals = tables.journals.filter((j) => j.id !== 'jF');
await sync.pull(sb, ME);
assert.equal(await db.journals.get('jF'), undefined);
assert.equal(await db.entries.get('f1'), undefined);
await settle();
assert.equal(await sync.pendingCount(), 0);

// A change the server refuses stays queued (and is not marked as uploaded), then goes on the next try.
await db.entries.put({ id: 'r1', journalId: 'jA', date: 900, title: 'Refused once', body: '', bookmarked: false, mediaIds: [], createdAt: 1, updatedAt: 1 });
await settle();
refuseNext = true;
const first = await sync.push(sb, ME.id);
assert.equal(first.refused.length, 1);
assert.equal(await sync.pendingCount(), 1, 'refused change stays queued');
const second = await sync.push(sb, ME.id);
assert.equal(second.refused.length, 0);
assert.ok(tables.entries.find((r) => r.id === 'r1'));
assert.equal(await sync.pendingCount(), 0);

// An unreadable (empty) photo is skipped and reported, and doesn't block the rest.
await db.entries.put({ id: 'p1', journalId: 'jA', date: 950, title: 'Phone photo', body: '', bookmarked: false, mediaIds: ['bad'], createdAt: 1, updatedAt: 1 });
await db.media.put({ id: 'bad', entryId: 'p1', kind: 'photo', blob: new Blob([], { type: 'image/jpeg' }) });
await settle();
const res = await sync.push(sb, ME.id);
assert.deepEqual(res.unreadable, ['Phone photo']);
assert.ok(tables.entries.find((r) => r.id === 'p1'), 'the entry itself still uploads');
assert.equal(files.has('p1/bad'), false);
assert.equal(await sync.pendingCount(), 0);
// Who wrote what: the server keeps the list, and it comes back to this device.
assert.deepEqual((await db.entries.get('p1'))!.contributors, ['u1'], 'writer is the first contributor');
const fe = tables.entries.find((r) => r.id === 'p1')!;
asUser = 'u2'; // a friend edits it on their device
Object.assign(fe, { data: { ...fe.data, body: 'added by friend' }, contributors: ['u1', 'u2'], updated_at: 2000, synced_at: stamp() });
asUser = ME.id;
await sync.pull(sb, ME);
assert.deepEqual((await db.entries.get('p1'))!.contributors, ['u1', 'u2']);
// Bookmarking isn't writing: nobody new joins, nobody is repeated.
await db.entries.update('p1', { bookmarked: true, updatedAt: 2001 });
await db.entries.update('p1', { body: 'Paul again', updatedAt: 2002 });
await settle();
await sync.push(sb, ME.id);
assert.deepEqual(fe.contributors, ['u1', 'u2']);
assert.ok(!('contributors' in fe.data), 'the list is not kept inside the entry text');
// Entries already on this device get the list on the first sync after the server update (same version).
await sync.withoutSync(async () => void (await db.entries.update('p1', { contributors: undefined })));
fe.synced_at = stamp();
await sync.pull(sb, ME);
assert.deepEqual((await db.entries.get('p1'))!.contributors, ['u1', 'u2']);
// Before the online database has the Version 3 update, entries still upload.
contributorsColumn = false;
await db.entries.put({ id: 'v2', journalId: 'jA', date: 990, title: 'Old server', body: '', bookmarked: false, mediaIds: [], createdAt: 1, updatedAt: 1 });
await settle();
const old = await sync.push(sb, ME.id);
assert.equal(old.refused.length, 0);
assert.ok(tables.entries.find((r) => r.id === 'v2'));
assert.equal(await sync.pendingCount(), 0);

// ─── Version 6.5: photos kept right on every device ─────────────────────────
const check = await import('../src/cloud/photoCheck');
const problems: string[] = [];
const onProblem = (what: string) => void problems.push(what);
const serverPhoto = async (entryId: string, id: string, text: string) => {
  const hash = await store.fingerprint(await new Blob([text]).arrayBuffer());
  tables.media.push({ id, entry_id: entryId, data: { id, entryId, kind: 'photo', type: 'image/jpeg', hash }, path: `${entryId}/${id}`, updated_at: 1, deleted: false, synced_at: stamp() });
  return hash;
};
let uploads = 0;
const realUpload = sb.storage.from().upload;
sb.storage.from = () => ({
  upload: async (p: string, blob: Blob) => (uploads++, realUpload(p, blob)),
  download: async (p: string) => (files.has(p) ? { data: files.get(p), error: null } : { data: null, error: { message: 'nf' } }),
});

// A download that fails is tried again at the next sync (it used to be skipped for good).
tables.entries.push({ id: 'e5', journal_id: 'jA', data: { id: 'e5', journalId: 'jA', date: 1000, title: 'Radio', body: '', bookmarked: false, mediaIds: ['m5'], createdAt: 1, updatedAt: 1 }, updated_at: 1, deleted: false, synced_at: stamp() });
const m5hash = await serverPhoto('e5', 'm5', 'radio sign');
await sync.pull(sb, ME, undefined, onProblem);
assert.equal(await db.media.get('m5'), undefined, 'download failed (file not there yet)');
assert.deepEqual(problems, ['photo_download'], 'and it is logged');
files.set('e5/m5', new Blob(['radio sign'], { type: 'image/jpeg' }));
await sync.pull(sb, ME, undefined, onProblem);
assert.equal(await (await store.getBlob(await db.media.get('m5')))!.text(), 'radio sign', 'the next sync gets it');
assert.equal((await db.media.get('m5'))!.hash, m5hash);
await settle();
assert.equal(await sync.pendingCount(), 0, 'downloads are not queued for upload');

// iPhone/iPad: files are kept as raw data in their own table.
store.setRawStorage(true);
await sync.withoutSync(async () => void (await Promise.all([db.media.clear(), db.files.clear()])));
await sync.pull(sb, ME, undefined, onProblem);
const m5 = (await db.media.get('m5'))!;
assert.equal(m5.blob, undefined, 'no stored Blob on iPhone');
assert.ok((await db.files.get('m5'))!.data instanceof ArrayBuffer, 'raw data instead');
assert.equal(await (await store.getBlob(m5))!.text(), 'radio sign');

// The wrong photo comes back from storage: the check notices and fetches the account's copy.
await db.files.put({ id: 'm5', data: await new Blob(['someone else']).arrayBuffer(), type: 'image/jpeg' });
store.setRepairer((m) => check.repairFile(sb, m, onProblem));
store.forgetChecks();
problems.length = 0;
assert.equal(await store.checkFile((await db.media.get('m5'))!), true, 'repaired');
assert.equal(await (await store.getBlob(await db.media.get('m5')))!.text(), 'radio sign', 'right photo again');
assert.deepEqual(problems, ['photo_wrong'], 'logged');
await settle();
assert.equal(await sync.pendingCount(), 0, 'a repair is not uploaded');
// A batch is checked at each sync too.
await db.files.put({ id: 'm5', data: await new Blob(['wrong again']).arrayBuffer(), type: 'image/jpeg' });
store.forgetChecks();
await check.checkSome();
assert.equal(await (await store.getBlob(await db.media.get('m5')))!.text(), 'radio sign', 'batch check repairs too');

// A photo saved the old way (Blob in the row) moves to raw data once, without uploading or adding a fingerprint.
await sync.withoutSync(async () => void (await db.media.put({ id: 'old', entryId: 'e5', kind: 'photo', blob: new Blob(['old way'], { type: 'image/png' }) })));
assert.equal(await store.convertOldFiles(sync.withoutSync), 1);
const oldRow = (await db.media.get("old"))!;
assert.equal(oldRow.blob, undefined);
assert.equal(oldRow.hash, undefined, 'the iPhone never adds fingerprints to older photos');
assert.equal(await (await store.getBlob(oldRow))!.text(), 'old way');
assert.equal((await store.getBlob(oldRow))!.type, 'image/png');
assert.equal(await store.convertOldFiles(sync.withoutSync), 0, 'only once');
await settle();
assert.equal(await sync.pendingCount(), 0);
// Deleting leaves the raw file behind until the tidy-up.
await sync.withoutSync(async () => void (await db.media.delete('old')));
await store.sweepFiles();
assert.equal(await db.files.get('old'), undefined, 'left-over file removed');
assert.ok(await db.files.get('m5'), 'files in use stay');

// A new photo added on the iPhone: stored as raw data with its fingerprint, uploads with it.
const fresh = await store.prepareAll([{ id: 'n1', entryId: 'e5', kind: 'photo', blob: new Blob(['backbone'], { type: 'image/jpeg' }) }]);
await db.transaction('rw', db.media, db.files, () => store.storePrepared(fresh));
await settle();
uploads = 0;
await sync.push(sb, ME.id);
assert.equal(uploads, 1);
assert.equal(await new Blob([files.get('e5/n1')!]).text(), 'backbone');
assert.equal(tables.media.find((r) => r.id === 'n1')!.data.hash, await store.fingerprint(await new Blob(['backbone']).arrayBuffer()));
assert.equal(tables.media.find((r) => r.id === 'n1')!.data.type, 'image/jpeg');

// Computers give older photos in their own journals a fingerprint; only the details upload.
store.setRawStorage(false);
await sync.withoutSync(async () => void (await db.media.put({ id: 'w1', entryId: 'e5', kind: 'photo', blob: new Blob(['windows'], { type: 'image/jpeg' }) })));
tables.media.push({ id: 'w1', entry_id: 'e5', data: { id: 'w1', entryId: 'e5', kind: 'photo', type: 'image/jpeg' }, path: 'e5/w1', updated_at: 1, deleted: false, synced_at: stamp() });
files.set('e5/w1', new Blob(['windows'], { type: 'image/jpeg' }));
assert.ok((await check.addFingerprints()) >= 1);
await settle();
uploads = 0;
await sync.push(sb, ME.id);
assert.equal(uploads, 0, 'the file is not uploaded again');
assert.equal(tables.media.find((r) => r.id === 'w1')!.data.hash, await store.fingerprint(await new Blob(['windows']).arrayBuffer()));
assert.equal(tables.media.find((r) => r.id === 'w1')!.data.type, 'image/jpeg', 'the file type is kept');
assert.equal(await sync.pendingCount(), 0);
console.log('sync test passed');
