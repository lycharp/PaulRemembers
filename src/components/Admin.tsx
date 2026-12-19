import { useEffect, useState } from 'react';
import { useCloud } from '../cloud/cloud';
import {
  adminActivity, adminDeleteJournal, adminGiveJournal, adminKeptJournals, adminPeople, adminRemoveMember, adminRequests,
  adminShares, adminTotals, adminUsage, approveRequest, declineRequest, getKeepDays, inactivate, KEEP_CHOICES, keepPreview,
  onlineSetupVersion, reactivate, refreshAdmin, setAdmin, setKeepDays, SETUP_VERSION, useAdmin,
  type Activity, type AdminPerson, type AdminRequest, type AdminShare, type AdminTotals, type AdminUsage, type KeptJournal,
} from '../cloud/admin';
import { refreshKeepDays } from '../cloud/trash';
import { addInvite, removeInvite } from '../cloud/sharing';
import type { Person } from '../cloud/people';
import { appInvite } from '../inviteEmail';
import { JournalDot } from '../journals';
import { PersonIcon } from './People';
import { Fold } from './Fold';
import { askSure } from './Confirm';
import { errText, SendInvite, useMyName } from './Sharing';

// Supabase Pro plan amounts, for the Usage bars (supabase.com/pricing, checked 2026-12-15).
// The app can't read the plan from Supabase, so change these by hand if the plan changes.
const PLAN_FILES = 100 * 1024 ** 3; // 100 GB of photos, videos and voice notes
const PLAN_DB = 8 * 1024 ** 3; // 8 GB database

const DAY = 864e5;
/** "today", "yesterday", "3 days ago", else a date like "Nov 14". */
function when(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

function size(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  if (bytes > 0) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return '0';
}

const asPerson = (p?: AdminPerson): Person | undefined =>
  p?.user_id ? { id: p.user_id, email: p.email, name: p.name ?? undefined, icon: p.icon ?? undefined, inactive: p.inactive || undefined } : undefined;
const nameFor = (p?: AdminPerson, email?: string) => p?.name || (p?.email ?? email ?? 'Someone').split('@')[0];

function Who({ p, email }: { p?: AdminPerson; email?: string }) {
  const person = asPerson(p);
  return (
    <span className={`member-person ${p?.inactive ? 'inactive' : ''}`} title={p?.inactive ? 'Inactive' : undefined}>
      {person ? <PersonIcon id={person.id} person={person} /> : <span className="person-icon emoji small faded">✉</span>}
      {person ? nameFor(p) : email ?? p?.email}
    </span>
  );
}


/** #/admin: only admins. Counts and dates only, never what anyone wrote. */
export function AdminPage() {
  const cloud = useCloud();
  const { admin } = useAdmin();
  const [checked, setChecked] = useState(false);
  const [requests, setRequests] = useState<AdminRequest[]>();
  const [people, setPeople] = useState<AdminPerson[]>();
  const [shares, setShares] = useState<AdminShare[]>();
  const [usage, setUsage] = useState<AdminUsage[]>();
  const [totals, setTotals] = useState<AdminTotals>();
  const [kept, setKept] = useState<KeptJournal[]>();
  const [keep, setKeep] = useState<number>();
  const [activity, setActivity] = useState<Activity[]>();
  const [error, setError] = useState('');
  const [v6Error, setV6Error] = useState('');
  /** The online database's setup.sql version (0 = from before version checks), or an error. */
  const [dbVersion, setDbVersion] = useState<number | string>();

  const reload = async () => {
    onlineSetupVersion().then(setDbVersion, (e) => setDbVersion(errText(e)));
    try {
      const [r, p, s, u, t] = await Promise.all([adminRequests(), adminPeople(), adminShares(), adminUsage(), adminTotals()]);
      setRequests(r); setPeople(p); setShares(s); setUsage(u); setTotals(t ?? undefined);
      setError('');
    } catch (e) {
      setError(errText(e));
    }
    // Version 6 parts load on their own, so the rest still works before setup.sql is re-run.
    try {
      const [k, d, a] = await Promise.all([adminKeptJournals(), getKeepDays(), adminActivity()]);
      setKept(k); setKeep(d); setActivity(a);
      setV6Error('');
    } catch (e) {
      setV6Error(errText(e));
    }
  };
  useEffect(() => {
    if (!admin) return;
    void reload();
  }, [admin]);
  useEffect(() => {
    const t = setTimeout(() => setChecked(true), 4000);
    return () => clearTimeout(t);
  }, []);

  if (!cloud.user) return <div className="settings"><h1>Admin</h1><p className="muted">Sign in first.</p></div>;
  if (!admin) return <div className="settings"><h1>Admin</h1><p className="muted">{checked ? 'Only admins can see this page.' : 'Checking…'}</p></div>;

  const byId = new Map((people ?? []).filter((p) => p.user_id).map((p) => [p.user_id!, p]));
  const byEmail = new Map((people ?? []).map((p) => [p.email.toLowerCase(), p]));
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      alert(errText(e));
    }
    await reload();
    refreshAdmin();
  };

  return (
    <div className="settings admin">
      <h1>Admin</h1>
      <p className="muted">Only admins see this page. It shows counts and dates only, never what anyone wrote.</p>
      <DatabaseVersion version={dbVersion} />
      {error && <p className="notice error">{error}</p>}
      <Requests requests={requests} byId={byId} act={act} />
      {v6Error && <p className="notice error">Inactive people, the waiting time and the Activity log: {v6Error}</p>}
      <People people={people} me={cloud.user.id} keep={keep ?? 30} act={act} />
      <Kept kept={kept} people={people} byId={byId} keep={keep ?? 30} act={act} />
      <Sharing shares={shares} byId={byId} byEmail={byEmail} act={act} />
      <Usage usage={usage} totals={totals} byId={byId} />
      <KeepSetting keep={keep} act={act} />
      <ActivityLog activity={activity} byId={byId} />
    </div>
  );
}

type Act = (fn: () => Promise<unknown>) => Promise<void>;

/** Whether the latest supabase/setup.sql has been run in Supabase. */
function DatabaseVersion({ version }: { version?: number | string }) {
  if (version === undefined) return <p className="muted small">Checking the online database…</p>;
  if (typeof version === 'string') return <p className="notice error">Couldn't check the online database: {version}</p>;
  if (version >= SETUP_VERSION) return <p className="notice ok">Online database is up to date (version {version}).</p>;
  return (
    <div className="notice error">
      <strong>The online database needs setup.sql run.</strong>{' '}
      {version ? `It has version ${version}; this app needs version ${SETUP_VERSION}.` : `It is from before version checks; this app needs version ${SETUP_VERSION}.`}
      <ol className="small">
        <li>Open <a href="https://github.com/lycharp/PaulRemembers/blob/main/supabase/setup.sql" target="_blank" rel="noreferrer">setup.sql on GitHub</a> and select Copy raw file (the copy button above the code).</li>
        <li>In Supabase, open SQL Editor → New query, paste it, and select Run.</li>
        <li>Come back here and reload the page.</li>
      </ol>
    </div>
  );
}

function Requests({ requests, byId, act }: { requests?: AdminRequest[]; byId: Map<string, AdminPerson>; act: Act }) {
  const waiting = (requests ?? []).filter((r) => r.status === 'waiting');
  return (
    <Fold id="admin-requests" title={<>Invite requests {waiting.length > 0 && <span className="count-dot">{waiting.length}</span>}</>} summary={!requests ? undefined : waiting.length ? `${waiting.length} waiting` : 'None waiting'} open={waiting.length > 0}>
      <p className="muted small">People who want to share a journal with someone who isn't in Paul Remembers yet.</p>
      {!requests ? <p className="muted small">Loading…</p> : !waiting.length ? <p className="muted small">No requests waiting.</p> : waiting.map((r) => (
        <div key={r.journal_id + r.email} className="request row">
          <span className="grow">
            <strong><Who p={byId.get(r.requested_by)} /></strong> wants to share <strong>{r.journal_name ?? 'a journal'}</strong> with <strong>{r.email}</strong>{' '}
            <span className="muted">· {r.role === 'editor' ? 'can edit' : 'can read'}</span>
            <span className="muted small block-line">Asked {when(r.created_at)}, {new Date(r.created_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
          </span>
          <button className="btn primary small" onClick={() => act(() => approveRequest(r.journal_id, r.email))}>Approve</button>
          <button className="btn small danger" onClick={async () => (await askSure({ message: <>Decline the request to share “{r.journal_name ?? 'a journal'}” with <strong>{r.email}</strong>?</>, yes: 'Yes, decline', note: 'They would have to ask again.' })) && act(() => declineRequest(r.journal_id, r.email))}>Decline</button>
        </div>
      ))}
      {waiting.length > 0 && <p className="muted small">Approve invites them and shares the journal in one step. The person who asked can then press <strong>Send invite</strong> next to their name to email them, or you can send an invite to the app from People.</p>}
    </Fold>
  );
}

function People({ people, me, keep, act }: { people?: AdminPerson[]; me: string; keep: number; act: Act }) {
  const myName = useMyName();
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState('');
  // Just invited: their invite email is sent by itself once they show in the list.
  const [justInvited, setJustInvited] = useState<string>();
  const [sent, setSent] = useState<Record<string, string>>({});
  // Active people A to Z, then invites not used yet, then inactive people A to Z.
  const group = (p: AdminPerson) => (p.inactive || p.blocked ? 2 : p.user_id ? 0 : 1);
  const sorted = [...(people ?? [])].sort((a, b) =>
    group(a) - group(b) || nameFor(a).localeCompare(nameFor(b), undefined, { sensitivity: 'base' }));

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    const who = email.trim().toLowerCase();
    await act(() => addInvite(who));
    setEmail('');
    setJustInvited(who);
    setMsg(`${who} can now create an account. An invite email is on its way (you get a copy). To send it again, press "Send invite" next to their name.`);
  };

  return (
    <Fold id="admin-people" title="People" summary={people && `${people.filter((p) => p.user_id && !p.inactive).length} active${people.some((p) => p.inactive) ? `, ${people.filter((p) => p.inactive).length} inactive` : ''}`}>
      <p className="muted small">Everyone who can use Paul Remembers. Only people here can create an account. Anyone an admin shares a journal with is added for you.</p>
      {!people ? <p className="muted small">Loading…</p> : (
        <ul className="plain admin-list">
          {sorted.map((p) => (
            <li key={p.email} className="row">
              <span className="grow">
                <strong><Who p={p} /></strong>{' '}
                {p.admin && <span className="pill admin">Admin</span>}
                {p.inactive ? <span className="pill blocked">Inactive</span> : p.blocked && <span className="pill blocked">Blocked</span>}
                {!p.user_id && <span className="pill wait">Invited</span>}
                <span className="muted small block-line">
                  {p.user_id
                    ? `${p.email} · joined ${when(p.joined_at)} · ${p.inactive ? `inactive since ${when(p.inactivated_at ?? null)}` : p.blocked ? "can't sign in" : p.last_active ? `last active ${when(p.last_active)}` : 'not active yet'}`
                    : `invited ${when(p.invited_at)} · hasn't joined yet${sent[p.email] ? ` · ${sent[p.email]}${/…$|not sent/.test(sent[p.email]) ? '' : ' ✓'}` : ''}`}
                </span>
              </span>
              {!p.user_id && <SendInvite to={p.email} journalId={null} mail={() => appInvite(p.email, myName)}
                autoSend={justInvited === p.email} onAutoSent={() => setJustInvited(undefined)}
                onSent={(what) => setSent((all) => ({ ...all, [p.email]: what }))} />}
              {!p.user_id && <button className="btn small ghost danger" onClick={async () => (await askSure({ message: <>Cancel the invite for <strong>{p.email}</strong>? They won't be able to create an account.</>, yes: 'Yes, cancel invite', note: 'To let them in later, invite them again.' })) && act(() => removeInvite(p.email))}>Cancel invite</button>}
              {p.user_id && p.user_id !== me && !p.blocked && (
                p.admin
                  ? <button className="btn small ghost" onClick={async () => (await askSure({ message: `Stop ${nameFor(p)} being an admin? They won't see this page or be able to invite people.`, yes: 'Yes, remove admin', final: false, note: 'You can make them an admin again later.' })) && act(() => setAdmin(p.user_id!, false))}>Remove admin</button>
                  : <button className="btn small ghost" onClick={() => confirm(`Make ${nameFor(p)} an admin? They'll see this page and can invite people.`) && act(() => setAdmin(p.user_id!, true))}>Make admin</button>
              )}
              {p.user_id && p.user_id !== me && !p.admin && (
                p.blocked || p.inactive
                  ? <button className="btn small ghost" onClick={async () => (await askSure({
                      message: <>Reactivate <strong>{nameFor(p)}</strong>? They can sign in again and are put back on the shared journals they were in (those that still exist). Their own journals come back if they are still in Recently deleted.</>,
                      yes: 'Yes, reactivate', final: false })) && act(async () => {
                      const [on, back] = await reactivate(p.user_id!);
                      setDone(`${nameFor(p)} is active again: back on ${plural(on, 'shared journal')}, ${plural(back, 'of their journals', 'of their journals')} brought back.`);
                    })}>Reactivate</button>
                  : <button className="btn small ghost danger" onClick={async () => (await askSure({
                      message: <>Make <strong>{nameFor(p)}</strong> inactive? They are signed out, can't sign in, and come off every shared journal they're in. Their own journals that nobody else wrote in go to Recently deleted and are deleted for good after {keep} days. Journals others wrote in are kept and listed under <strong>Kept journals</strong>. Everything they wrote or said in other people's journals stays, greyed out.</>,
                      yes: 'Yes, make inactive', final: false,
                      note: <>Reactivate brings it all back, as long as it's within {keep} days.</> })) && act(async () => {
                      const [off, gone, keptN] = await inactivate(p.user_id!);
                      setDone(`${nameFor(p)} is inactive: taken off ${plural(off, 'shared journal')}, ${plural(gone, 'journal')} to Recently deleted, ${plural(keptN, 'journal')} kept.`);
                    })}>Inactivate</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="row" onSubmit={invite}>
        <input className="text-input grow" type="email" required placeholder="New email invite" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="btn">Invite</button>
      </form>
      {msg && <p className="small">{msg}</p>}
      {done && <p className="small notice">{done}</p>}
    </Fold>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Shared journals of inactive people that were kept because others wrote in them. */
function Kept({ kept, people, byId, keep, act }: { kept?: KeptJournal[]; people?: AdminPerson[]; byId: Map<string, AdminPerson>; keep: number; act: Act }) {
  const [giving, setGiving] = useState<string>();
  const [to, setTo] = useState('');
  if (!kept?.length) return null;
  const active = (people ?? []).filter((p) => p.user_id && !p.inactive && !p.blocked).sort((a, b) => nameFor(a).localeCompare(nameFor(b)));
  return (
    <Fold id="admin-kept" title="Kept journals" summary={plural(kept.length, 'journal')}>
      <p className="muted small">Journals of inactive people that others wrote or commented in, so they weren't deleted. Keep them, give one to someone else (they become its owner), or delete it.</p>
      <ul className="plain admin-list">
        {kept.map((k) => {
          const owner = byId.get(k.owner_id);
          const name = k.journal_name ?? 'Untitled journal';
          return (
            <li key={k.journal_id}>
              <div className="row">
                <strong className="grow"><JournalDot color={k.journal_color ?? undefined} /> {name}</strong>
                <span className="muted small"><Who p={owner} /></span>
              </div>
              <div className="row">
                <span className="grow muted small">{plural(k.entries, 'entry', 'entries')} · kept since {when(k.inactivated_at)}</span>
                {giving === k.journal_id ? (
                  <>
                    <select className="text-input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Give to">
                      <option value="">Give to…</option>
                      {active.map((p) => <option key={p.user_id} value={p.user_id!}>{nameFor(p)} ({p.email})</option>)}
                    </select>
                    <button className="btn small primary" disabled={!to} onClick={async () => {
                      const who = byId.get(to);
                      if (!(await askSure({ message: <>Give “{name}” to <strong>{nameFor(who)}</strong>? They become its owner and can rename, share or delete it. Everyone it's shared with keeps their access.</>, yes: 'Yes, give it', final: false }))) return;
                      await act(() => adminGiveJournal(k.journal_id, to));
                      setGiving(undefined); setTo('');
                    }}>Give</button>
                    <button className="btn small ghost" onClick={() => { setGiving(undefined); setTo(''); }}>Cancel</button>
                  </>
                ) : (
                  <>
                    <button className="btn small ghost" onClick={() => { setGiving(k.journal_id); setTo(''); }}>Give to…</button>
                    <button className="btn small ghost danger" onClick={async () => (await askSure({
                      message: <>Delete “{name}”? Nobody will see it any more. It waits in Recently deleted for {keep} days, then it's deleted for good with everything in it, including what others wrote.</>,
                      yes: 'Yes, delete', final: false,
                      note: <>Reactivating {nameFor(owner)} within {keep} days brings it back.</> })) && act(() => adminDeleteJournal(k.journal_id))}>Delete</button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Fold>
  );
}

/** "Keep deleted things for": one wait for everything. */
function KeepSetting({ keep, act }: { keep?: number; act: Act }) {
  const [msg, setMsg] = useState('');
  if (keep === undefined) return null;
  const choose = async (d: number) => {
    if (d === keep) return;
    let warning = '';
    if (d < keep) {
      const p = await keepPreview(d).catch(() => undefined);
      if (p?.items) warning = ` ${plural(p.items, 'journal or entry', 'journals and entries')} deleted more than ${d} days ago will be deleted for good tonight${p.inactiveJournals ? `, including ${plural(p.inactiveJournals, 'journal')} of inactive people` : ''}.`;
    }
    if (!(await askSure({ message: <>Keep deleted things for {d} days instead of {keep}?{warning}</>, yes: `Yes, ${d} days`, final: !!warning }))) return;
    await act(async () => {
      await setKeepDays(d);
      await refreshKeepDays();
    });
    setMsg(`Now ${d} days. It counts from when each thing was deleted, so it applies to everything already waiting.`);
  };
  return (
    <Fold id="admin-keep" title="Keep deleted things for" summary={`${keep} days`}>
      <p className="muted small">One wait for everything: how long deleted journals and entries stay in Recently deleted, how long an inactive person's journals wait before they're deleted for good, and how many nights of database backups are kept. It counts from when each thing was deleted, so changing it applies to everything already waiting.</p>
      <div className="row" role="group" aria-label="Keep deleted things for">
        {KEEP_CHOICES.map((d) => (
          <button key={d} className={`btn small ${d === keep ? 'primary' : 'ghost'}`} aria-pressed={d === keep} onClick={() => void choose(d)}>{d} days</button>
        ))}
      </div>
      <p className="muted small">Backblaze keeps earlier copies of photos and videos for 30 days whatever you choose here (that's set in Backblaze itself).</p>
      {msg && <p className="small">{msg}</p>}
    </Fold>
  );
}

const ACTIONS: Record<string, string> = {
  restore: 'Restored',
  delete_now: 'Deleted now',
  purge: 'Cleared Recently deleted',
  from_backup: 'Restore from nightly backup',
  inactivate: 'Made inactive',
  reactivate: 'Reactivated',
  give_journal: 'Gave a kept journal away',
  delete_journal: 'Deleted a kept journal',
  keep_days: 'Changed how long deleted things are kept',
};

const FAILED: Record<string, string> = {
  restore: 'Restore', delete_now: 'Delete now', inactivate: 'Inactivate', reactivate: 'Reactivate',
  give_journal: 'Give a kept journal away', delete_journal: 'Delete a kept journal', keep_days: 'Change how long deleted things are kept',
};

/** Photo sync problems a device reported (Version 6.5); no titles or photos, just what happened. */
const SYNC_PROBLEMS: Record<string, string> = {
  photo_download: 'A photo or video didn’t download',
  photo_wrong: 'Wrong photo or video found on a device',
  photo_check: 'The account’s copy didn’t match its fingerprint',
  photo_upload: 'A photo or video upload was refused',
  photo_too_big: 'A video was too big to upload',
  photo_unreadable: 'A photo or video couldn’t be read on a device',
};

const title = (a: Activity) =>
  SYNC_PROBLEMS[a.action] ? `⚠ Sync problem: ${SYNC_PROBLEMS[a.action]}` : a.ok ? ACTIONS[a.action] ?? a.action : `✗ Failed: ${FAILED[a.action] ?? ACTIONS[a.action] ?? a.action}`;

/** What happened, who did it, and whether it worked (kept a year). */
function ActivityLog({ activity, byId }: { activity?: Activity[]; byId: Map<string, AdminPerson> }) {
  const [shown, setShown] = useState(25);
  if (!activity) return null;
  return (
    <Fold id="admin-activity" title="Activity" summary={activity[0] ? `Latest ${when(activity[0].at)}` : 'Nothing yet'}>
      <p className="muted small">Restores, deletes, the nightly clean-up and admin changes, anything that failed, and photo sync problems a device reported. Kept for a year.</p>
      {!activity.length ? <p className="muted small">Nothing yet.</p> : (
        <ul className="plain admin-list activity-list">
          {activity.slice(0, shown).map((a, i) => (
            <li key={i} className={a.ok ? '' : 'failed'}>
              <div className="row">
                <strong className="grow">{title(a)}{a.journal_name ? ` · ${a.journal_name}` : ''}</strong>
                <span className="muted small">{when(a.at)}, {new Date(a.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
              </div>
              <div className="muted small">
                {a.actor ? <Who p={byId.get(a.actor)} /> : 'Nightly job'}
                {a.person && a.person !== a.actor && <> · about <Who p={byId.get(a.person)} /></>}
                {a.detail && <> · {a.detail}</>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {activity.length > shown && <button className="btn small ghost" onClick={() => setShown(shown + 50)}>Show more</button>}
    </Fold>
  );
}

function Sharing({ shares, byId, byEmail, act }: { shares?: AdminShare[]; byId: Map<string, AdminPerson>; byEmail: Map<string, AdminPerson>; act: Act }) {
  const journals = new Map<string, AdminShare[]>();
  for (const s of shares ?? []) journals.set(s.journal_id, [...(journals.get(s.journal_id) ?? []), s]);
  return (
    <Fold id="admin-sharing" title="Sharing" summary={shares && (journals.size ? plural(journals.size, 'shared journal') : 'None yet')}>
      <p className="muted small">Every journal that's shared, and with whom.</p>
      {!shares ? <p className="muted small">Loading…</p> : !journals.size ? <p className="muted small">No journals are shared yet.</p> : (
        <ul className="plain admin-list">
          {[...journals.values()].map((list) => {
            const j = list[0];
            return (
              <li key={j.journal_id}>
                <div className="row"><strong className="grow"><JournalDot color={j.journal_color ?? undefined} /> {j.journal_name ?? 'Untitled journal'}</strong><span className="muted small">owned by {nameFor(byId.get(j.owner_id))}</span></div>
                {list.map((m) => (
                  <div key={m.email} className="row small share-member">
                    <span className="grow"><Who p={byEmail.get(m.email.toLowerCase())} email={m.email} /> · {m.role === 'editor' ? 'can edit' : 'can read'}</span>
                    <button className="btn small ghost danger" onClick={async () => (await askSure({ message: <>Stop sharing “{j.journal_name ?? 'this journal'}” with <strong>{m.email}</strong>? They will no longer see it or anything in it.</>, yes: 'Yes, remove', note: 'To let them back in, the owner would share it with them again.' })) && act(() => adminRemoveMember(m.journal_id, m.email))}>Remove</button>
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      )}
    </Fold>
  );
}

function Usage({ usage, totals, byId }: { usage?: AdminUsage[]; totals?: AdminTotals; byId: Map<string, AdminPerson> }) {
  const bar = (used: number, of: number) => <div className="usage-bar"><i style={{ width: `${Math.min(100, (used / of) * 100)}%` }} /></div>;
  return (
    <Fold id="admin-usage" title="Usage" summary={totals && `${size(totals.file_bytes)} of files`}>
      {totals && (
        <>
          <div className="stats">
            <div><b>{totals.people}</b><span className="muted small">people</span></div>
            <div><b>{totals.journals}</b><span className="muted small">journals</span></div>
            <div><b>{totals.entries}</b><span className="muted small">entries</span></div>
            <div><b>{totals.entries_this_week}</b><span className="muted small">new this week</span></div>
          </div>
          <div className="small"><strong>Photos, videos and voice notes:</strong> {size(totals.file_bytes)} of 100 GB</div>
          {bar(totals.file_bytes, PLAN_FILES)}
          <div className="small"><strong>Database:</strong> {size(totals.db_bytes)} of 8 GB</div>
          {bar(totals.db_bytes, PLAN_DB)}
        </>
      )}
      {!usage ? <p className="muted small">Loading…</p> : (
        <ul className="plain admin-list usage-list">
          {usage.map((u) => (
            <li key={u.journal_id}>
              <div className="row"><strong className="grow"><JournalDot color={u.journal_color ?? undefined} /> {u.journal_name ?? 'Untitled journal'}</strong><span className="muted small">{nameFor(byId.get(u.owner_id))}</span></div>
              <div className="muted small">
                {[`${u.entries} ${u.entries === 1 ? 'entry' : 'entries'}`, u.photos && `${u.photos} photos`, u.videos && `${u.videos} videos`, u.voice && `${u.voice} voice notes`, size(u.bytes) !== '0' && size(u.bytes), u.last_updated && `updated ${when(u.last_updated)}`].filter(Boolean).join(' · ')}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
}
