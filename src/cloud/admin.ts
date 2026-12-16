/**
 * The Admin page (admins only) and invite requests. Supabase checks that the
 * signed-in person is an admin for every admin call; everything here is counts,
 * dates, names and email addresses, never what anyone wrote.
 */
import { useEffect, useState } from 'react';
import { supabase, useCloud } from './cloud';
import { isAdmin } from './sharing';
import type { Member } from './sharing';

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(fn, args);
  if (error) {
    if (/schema cache|does not exist|could not find/i.test(error.message)) throw new Error(NEEDS_UPDATE);
    throw error;
  }
  return data as T;
}

/**
 * The online database version this app expects: the number at the very end of
 * supabase/setup.sql. Raise both together whenever setup.sql changes
 * (npm test checks that they match).
 */
export const SETUP_VERSION = 1;

/** The version setup.sql last wrote into the online database; 0 = from before version checks. */
export async function onlineSetupVersion(): Promise<number> {
  const { data, error } = await supabase().rpc('setup_version');
  if (error) {
    if (/schema cache|does not exist|could not find/i.test(error.message)) return 0;
    throw error;
  }
  return Number(data ?? 0);
}

export const NEEDS_UPDATE = 'The online database needs the Admin update first (run the latest supabase/setup.sql in the Supabase SQL Editor).';

// ─── Invite requests ───────────────────────────────────────────────────────

export interface InviteRequest {
  journal_id: string;
  email: string;
  role: Member['role'];
  status: 'waiting' | 'declined';
  created_at: string;
}
export interface AdminRequest extends InviteRequest {
  journal_name: string | null;
  journal_color: string | null;
  requested_by: string;
}

/** Ask an admin to invite this person and share the journal with them. */
export const requestInvite = (journalId: string, email: string, role: Member['role']) =>
  call<void>('request_invite', { j: journalId, e: email.trim().toLowerCase(), r: role }).then(() => notifyChange());

/** Your own requests for one journal (waiting or declined). */
export async function myRequests(journalId: string): Promise<InviteRequest[]> {
  const { data, error } = await supabase().from('invite_requests').select('journal_id, email, role, status, created_at').eq('journal_id', journalId).order('created_at');
  if (error) return []; // not set up yet
  return (data ?? []) as InviteRequest[];
}

/** Cancel a waiting request, or clear a declined one. */
export async function removeRequest(journalId: string, email: string) {
  const { error } = await supabase().from('invite_requests').delete().eq('journal_id', journalId).eq('email', email);
  if (error) throw error;
  notifyChange();
}

export const adminRequests = () => call<AdminRequest[]>('admin_requests').then((r) => r ?? []);
export const approveRequest = (j: string, e: string) => call<void>('approve_request', { j, e }).then(() => notifyChange());
export const declineRequest = (j: string, e: string) => call<void>('decline_request', { j, e }).then(() => notifyChange());

// ─── People, sharing and usage ─────────────────────────────────────────────

export interface AdminPerson {
  user_id: string | null; // null: invited, no account yet
  email: string;
  name: string | null;
  icon: string | null;
  joined_at: string | null;
  last_active: string | null;
  admin: boolean;
  blocked: boolean;
  invited_at: string | null;
  /** An admin made them inactive (Version 6). */
  inactive?: boolean;
  inactivated_at?: string | null;
}
export interface AdminShare {
  journal_id: string;
  journal_name: string | null;
  journal_color: string | null;
  owner_id: string;
  email: string;
  role: Member['role'];
}
export interface AdminUsage {
  journal_id: string;
  journal_name: string | null;
  journal_color: string | null;
  owner_id: string;
  entries: number;
  photos: number;
  videos: number;
  voice: number;
  bytes: number;
  last_updated: string | null;
}
export interface AdminTotals {
  people: number;
  journals: number;
  entries: number;
  entries_this_week: number;
  file_bytes: number;
  db_bytes: number;
}

export const adminPeople = () => call<AdminPerson[]>('admin_people').then((r) => r ?? []);
export const adminShares = () => call<AdminShare[]>('admin_shares').then((r) => r ?? []);
export const adminUsage = () => call<AdminUsage[]>('admin_usage').then((r) => (r ?? []).map((u) => ({ ...u, entries: +u.entries, photos: +u.photos, videos: +u.videos, voice: +u.voice, bytes: +u.bytes })));
export const adminTotals = () => call<AdminTotals[]>('admin_totals').then((r) => {
  const t = r?.[0];
  return t && { people: +t.people, journals: +t.journals, entries: +t.entries, entries_this_week: +t.entries_this_week, file_bytes: +t.file_bytes, db_bytes: +t.db_bytes };
});
export const setAdmin = (uid: string, make: boolean) => call<void>('admin_set_admin', { uid, make });
export const setBlocked = (uid: string, block: boolean) => call<void>('admin_set_blocked', { uid, block });
export const adminRemoveMember = (j: string, e: string) => call<void>('admin_remove_member', { j, e });

// ─── Inactive people, kept journals, the waiting time and the Activity log ──

/** Steps that fail are written to the Activity log (a failed step undoes its own log line). */
async function logged<T>(action: string, journalId: string | null, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    await supabase().rpc('log_failure', { a: action, j: journalId, d: e instanceof Error ? e.message : String(e) }).then(() => {}, () => {});
    throw e;
  }
}

/** Returns [shared journals they were taken off, their journals to Recently deleted, journals kept]. */
export const inactivate = (uid: string) =>
  logged('inactivate', null, () => call<string>('admin_inactivate', { uid })).then((r) => r.split('|').map(Number) as [number, number, number]);
/** Returns [shared journals they are back on, their journals brought back]. */
export const reactivate = (uid: string) =>
  logged('reactivate', null, () => call<string>('admin_reactivate', { uid })).then((r) => r.split('|').map(Number) as [number, number]);

export interface KeptJournal {
  journal_id: string;
  journal_name: string | null;
  journal_color: string | null;
  owner_id: string;
  entries: number;
  inactivated_at: string;
}
export const adminKeptJournals = () => call<KeptJournal[]>('admin_kept_journals').then((r) => (r ?? []).map((k) => ({ ...k, entries: +k.entries })));
export const adminDeleteJournal = (j: string) => logged('delete_journal', j, () => call<void>('admin_delete_journal', { j }));
export const adminGiveJournal = (j: string, toUser: string) => logged('give_journal', j, () => call<void>('admin_give_journal', { j, to_user: toUser }));

export const KEEP_CHOICES = [7, 15, 30] as const;
export const getKeepDays = () => call<number>('keep_days');
export const setKeepDays = (d: number) => logged('keep_days', null, () => call<void>('admin_set_keep_days', { d }));
/** What would go the next night with a wait of d days. */
export const keepPreview = (d: number) => call<{ items: number; journals: number; inactive_journals: number }[]>('admin_keep_preview', { d })
  .then((r) => ({ items: +(r?.[0]?.items ?? 0), journals: +(r?.[0]?.journals ?? 0), inactiveJournals: +(r?.[0]?.inactive_journals ?? 0) }));

export interface Activity {
  at: string;
  actor: string | null; // null = the nightly job
  action: string;
  person: string | null;
  journal_id: string | null;
  journal_name: string | null;
  detail: string | null;
  ok: boolean;
}
export const adminActivity = () => call<Activity[]>('admin_activity').then((r) => r ?? []);

// ─── Is this an admin, and how many requests are waiting? ─────────────────

const listeners = new Set<() => void>();
function notifyChange() {
  for (const l of listeners) l();
}

export interface AdminState {
  admin: boolean;
  waiting: number;
}

/** Checked when signing in, when the app comes back to the front, and after any request changes. */
export function useAdmin(): AdminState {
  const { user } = useCloud();
  const [state, setState] = useState<AdminState>({ admin: false, waiting: 0 });
  useEffect(() => {
    if (!user) {
      setState({ admin: false, waiting: 0 });
      return;
    }
    let alive = true;
    const check = async () => {
      const admin = await isAdmin();
      let waiting = 0;
      if (admin) waiting = (await adminRequests().catch(() => [])).filter((r) => r.status === 'waiting').length;
      if (alive) setState({ admin, waiting });
    };
    void check();
    const onShow = () => document.visibilityState === 'visible' && void check();
    document.addEventListener('visibilitychange', onShow);
    listeners.add(check);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onShow);
      listeners.delete(check);
    };
  }, [user?.id]);
  return state;
}

/** Tell every useAdmin() to check again (after approving, blocking, etc.). */
export const refreshAdmin = notifyChange;
