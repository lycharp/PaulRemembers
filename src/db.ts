import Dexie, { type Table } from 'dexie';

export type MediaKind = 'photo' | 'video' | 'audio' | 'map';

export interface Place {
  name: string;
  lat?: number;
  lng?: number;
}

export interface Journal {
  id: string;
  name: string;
  color?: string;
  createdAt: number;
  updatedAt: number;
  /** Set once the journal is synced to an account. */
  ownerId?: string;
  ownerEmail?: string;
  /** Your access: someone else's journal shared with you is 'editor' or 'viewer'. */
  role?: 'owner' | 'editor' | 'viewer';
  /** A journal the app made for you: 'orphans' is "Orphaned Entries" (see orphansJournal). */
  system?: 'orphans';
}

export interface Entry {
  id: string;
  /** The journal this entry belongs to. */
  journalId: string;
  /** When the entry is dated, in ms since epoch. */
  date: number;
  title: string;
  /** Plain text; blank lines separate paragraphs. */
  body: string;
  bookmarked: boolean;
  mood?: string;
  /** A reflection prompt the entry was written in response to. */
  prompt?: string;
  place?: Place;
  /** Ordered ids into the media table. */
  mediaIds: string[];
  /** Transcripts kept after their voice recording was deleted from the entry. */
  transcripts?: string[];
  /** Set for imported entries so a re-import does not create duplicates. */
  sourceKey?: string;
  /**
   * Account ids of everyone who wrote or changed it, in the order they joined
   * in (kept by the online database; shown in shared journals).
   */
  contributors?: string[];
  /** Account id of whoever last saved a change to the writing (named in the "changed while you were editing" warning). */
  editedBy?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Media {
  id: string;
  entryId: string;
  kind: MediaKind;
  /**
   * The file. On iPhone and iPad it is kept in the "files" table instead (see
   * src/mediaStore.ts) and is missing here; read it with getBlob().
   */
  blob: Blob;
  /** Size of the file in bytes. */
  size?: number;
  /**
   * Fingerprint of the file (SHA-256, hex). Syncs with the details, so any
   * device can check that its copy is the right one (see src/mediaStore.ts).
   */
  hash?: string;
  caption?: string;
  /** Speech-to-text of an audio recording, once someone has asked for it. */
  transcript?: string;
  /** Videos: a still picture (JPEG data URL) shown as the thumbnail. */
  poster?: string;
  /** When the photo/video was captured, if known. */
  takenAt?: number;
  place?: Place;
}

/** A file kept as raw data (iPhone/iPad). */
export interface StoredFile {
  id: string;
  data: ArrayBuffer;
  type: string;
}

class JournalDB extends Dexie {
  journals!: Table<Journal, string>;
  entries!: Table<Entry, string>;
  media!: Table<Media, string>;
  settings!: Table<{ key: string; value: unknown }, string>;
  /** iPhone/iPad: the bytes of each photo, video and recording (by media id). */
  files!: Table<StoredFile, string>;

  constructor() {
    super('journal');
    this.version(1).stores({
      entries: 'id, date, bookmarked, sourceKey, updatedAt',
      media: 'id, entryId',
      settings: 'key',
    });
    // v2: multiple journals. Existing entries move into a default journal.
    this.version(2)
      .stores({
        journals: 'id, name, updatedAt',
        entries: 'id, journalId, date, bookmarked, sourceKey, updatedAt',
      })
      .upgrade(async (tx) => {
        const now = Date.now();
        const journal: Journal = { id: newId(), name: DEFAULT_JOURNAL_NAME, color: JOURNAL_COLORS[0], createdAt: now, updatedAt: now };
        await tx.table('journals').add(journal);
        await tx.table('entries').toCollection().modify((e: Entry) => {
          e.journalId = journal.id;
          e.updatedAt = now;
        });
      });
    // v3: iPhone and iPad keep files as raw data in their own table (Safari
    // could hand back the wrong photo for a stored file).
    this.version(3).stores({ files: 'id' });
    // Fresh installs get a default journal too.
    this.on('populate', (tx) => {
      const now = Date.now();
      tx.table('journals').add({ id: newId(), name: DEFAULT_JOURNAL_NAME, color: JOURNAL_COLORS[0], createdAt: now, updatedAt: now });
    });
  }
}

export const newId = () => crypto.randomUUID();

export const DEFAULT_JOURNAL_NAME = 'My Journal';
export const JOURNAL_COLORS = ['#6d4bd8', '#d8584b', '#2e9e6a', '#d89a2b', '#2f7fd8', '#c64ba8', '#5f6b7a'];

export const db = new JournalDB();

export async function getSetting<T>(key: string): Promise<T | undefined> {
  return (await db.settings.get(key))?.value as T | undefined;
}

export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value });
}

export async function deleteEntry(id: string) {
  await db.transaction('rw', db.entries, db.media, db.files, async () => {
    const ids = await db.media.where('entryId').equals(id).primaryKeys();
    await db.files.bulkDelete(ids);
    await db.media.bulkDelete(ids);
    await db.entries.delete(id);
  });
}

/** Every journal, oldest first, with "Orphaned Entries" last. There is always at least one. */
export async function listJournals(): Promise<Journal[]> {
  return (await db.journals.toArray()).sort((a, b) => Number(isSystemJournal(a)) - Number(isSystemJournal(b)) || a.createdAt - b.createdAt);
}

/** Yours, as opposed to one someone else shared with you. */
export const isOwnJournal = (j: Journal) => !j.role || j.role === 'owner';
/** Your "Orphaned Entries" journal (listed last, under System journals). */
export const isSystemJournal = (j: Journal) => !!j.system && isOwnJournal(j);
export const ORPHANS_NAME = 'Orphaned Entries';

/** Your "Orphaned Entries" journal, made the first time entries are moved there. */
export async function orphansJournal(): Promise<Journal> {
  const found = (await listJournals()).find((j) => isSystemJournal(j) && j.system === 'orphans');
  if (found) return found;
  const now = Date.now();
  const journal: Journal = { id: newId(), name: ORPHANS_NAME, color: '#8d8d99', system: 'orphans', createdAt: now, updatedAt: now };
  await db.journals.add(journal);
  return journal;
}
/** You can add and change entries in it. */
export const isWritableJournal = (j: Journal) => j.role !== 'viewer';

/** The journal new entries go to when none is chosen: your oldest one. */
export async function defaultJournalId(): Promise<string> {
  const all = (await listJournals()).filter((j) => isOwnJournal(j) && !isSystemJournal(j));
  if (all.length) return all[0].id;
  return (await createJournal(DEFAULT_JOURNAL_NAME)).id;
}

export async function createJournal(name: string, color?: string): Promise<Journal> {
  const now = Date.now();
  const count = await db.journals.count();
  const journal: Journal = { id: newId(), name: name.trim() || 'Untitled journal', color: color ?? JOURNAL_COLORS[count % JOURNAL_COLORS.length], createdAt: now, updatedAt: now };
  await db.journals.add(journal);
  return journal;
}

export async function updateJournal(id: string, patch: Partial<Pick<Journal, 'name' | 'color'>>) {
  await db.journals.update(id, { ...patch, updatedAt: Date.now() });
}

/** Deletes a journal and moves its entries into another one, so nothing is lost. */
export async function deleteJournal(id: string, moveTo: string) {
  if (id === moveTo) throw new Error('Choose a different journal to move the entries to.');
  const now = Date.now();
  await db.transaction('rw', db.journals, db.entries, async () => {
    await db.entries.where('journalId').equals(id).modify({ journalId: moveTo, updatedAt: now });
    await db.journals.delete(id);
  });
}

/**
 * Deletes journals together with all their entries, photos and recordings.
 * When signed in, the deletion syncs: the journals are gone from the account
 * online and for anyone they were shared with.
 */
export async function deleteJournalsAndEntries(ids: string[]) {
  await db.transaction('rw', db.journals, db.entries, db.media, async () => {
    const entryIds = await db.entries.where('journalId').anyOf(ids).primaryKeys();
    await db.media.where('entryId').anyOf(entryIds).delete();
    await db.entries.bulkDelete(entryIds);
    await db.journals.bulkDelete(ids);
  });
}

export async function moveEntry(id: string, journalId: string) {
  await db.entries.update(id, { journalId, updatedAt: Date.now() });
}

export function emptyEntry(journalId: string): Entry {
  const now = Date.now();
  return {
    id: newId(),
    journalId,
    date: now,
    title: '',
    body: '',
    bookmarked: false,
    mediaIds: [],
    createdAt: now,
    updatedAt: now,
  };
}
