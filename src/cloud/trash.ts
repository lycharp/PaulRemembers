/**
 * Recently deleted: journals and entries deleted while signed in wait online
 * for 30 days (table 'trash', filled by the database itself), so they can be
 * brought back. After 30 days the nightly backup job removes them for good.
 */
import { supabase, syncNow } from './cloud';

/** How long deleted things wait before they are gone for good. */
export const TRASH_DAYS = 30;

export interface Deleted {
  kind: 'journal' | 'entry';
  id: string;
  journalId: string;
  /** Journal name or entry title. */
  title: string;
  /** Entries: the entry's own date (ms). */
  date?: number;
  /** Photos, videos and recordings that come back with it. */
  files: number;
  /** Journals: how many entries come back with it. */
  entries: number;
  deletedAt: string;
  deletedBy: string | null;
  /** Journals: how many people it was shared with (they get it back with it). */
  sharedWith: number;
  /** Put here from a nightly backup: that night's date (YYYY-MM-DD). */
  fromBackup?: string;
}

interface Row { kind: 'journal' | 'entry' | 'media'; id: string; journal_id: string | null; entry_id: string | null; data: Record<string, unknown>; deleted_at: string; deleted_by: string | null; from_backup: string | null; extra?: { members?: unknown[] } | null }

const NOT_READY = /schema cache|does not exist|could not find/i;
const HOUR = 60 * 60 * 1000;

/** Everything you can bring back, newest first. null = the online database isn't updated yet. */
export async function listDeleted(): Promise<{ items: Deleted[]; journalNames: Map<string, string> } | null> {
  const sb = supabase();
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('trash').select('kind, id, journal_id, entry_id, data, deleted_at, deleted_by, from_backup, extra').in('kind', ['journal', 'entry']).order('deleted_at', { ascending: false }).range(from, from + 999);
    if (error) {
      if (NOT_READY.test(error.message)) return null;
      throw error;
    }
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) break;
  }
  const journalNames = new Map<string, string>();
  for (const r of rows) if (r.kind === 'journal') journalNames.set(r.id, String(r.data.name ?? 'Untitled journal'));

  const filesOf = (r: Row) => (Array.isArray(r.data.mediaIds) ? r.data.mediaIds.length : 0);
  const entries = rows.filter((r) => r.kind === 'entry');
  const items: Deleted[] = [];
  for (const r of rows) {
    if (r.kind === 'journal') {
      // The entries that went with the journal come back with it (same rule as the database).
      const since = new Date(r.deleted_at).getTime() - HOUR;
      const its = entries.filter((e) => e.journal_id === r.id && new Date(e.deleted_at).getTime() >= since);
      items.push({ kind: 'journal', id: r.id, journalId: r.id, title: journalNames.get(r.id)!, files: its.reduce((n, e) => n + filesOf(e), 0), entries: its.length, sharedWith: r.extra?.members?.length ?? 0, deletedAt: r.deleted_at, deletedBy: r.deleted_by, fromBackup: r.from_backup ?? undefined });
    } else {
      const jr = rows.find((j) => j.kind === 'journal' && j.id === r.journal_id);
      // Shown inside its journal's line instead, when it went with the journal.
      if (jr && new Date(r.deleted_at).getTime() >= new Date(jr.deleted_at).getTime() - HOUR) continue;
      const date = Number(r.data.date);
      items.push({ kind: 'entry', id: r.id, journalId: r.journal_id ?? '', title: String(r.data.title ?? '').trim(), date: Number.isFinite(date) ? date : undefined, files: filesOf(r), entries: 0, sharedWith: 0, deletedAt: r.deleted_at, deletedBy: r.deleted_by, fromBackup: r.from_backup ?? undefined });
    }
  }
  return { items, journalNames };
}

function friendly(e: { message?: string }) {
  return new Error(/fetch|network/i.test(e.message ?? '') ? "Couldn't reach the internet. Try again when you're online." : e.message || 'Something went wrong. Please try again.');
}

/** Bring it back on every device (it arrives with the next sync). */
export async function restoreDeleted(d: Pick<Deleted, 'kind' | 'id'>) {
  const { error } = await supabase().rpc('restore_deleted', { k: d.kind, i: d.id });
  if (error) throw friendly(error);
  await syncNow();
}

/** Delete it for good now instead of in 30 days. */
export async function eraseDeleted(d: Pick<Deleted, 'kind' | 'id'>) {
  const { error } = await supabase().rpc('erase_deleted', { k: d.kind, i: d.id });
  if (error) throw friendly(error);
}

/** Days left before it's gone for good (at least 1 while it's still listed). */
export function daysLeft(deletedAt: string, now = Date.now()) {
  const left = new Date(deletedAt).getTime() + TRASH_DAYS * 24 * HOUR - now;
  return Math.max(1, Math.ceil(left / (24 * HOUR)));
}
