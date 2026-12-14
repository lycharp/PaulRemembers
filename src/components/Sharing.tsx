import { useFold } from './Fold';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCloud } from '../cloud/cloud';
import { copyInvite, journalInvite, sendInviteEmail, type InviteEmail } from '../inviteEmail';
import { cloudConfigured } from '../cloud/config';
import { nameOf, nameWithState, refreshPeople, usePeople, type Person } from '../cloud/people';
import { PersonIcon } from './People';
import { addMember, changeMemberRole, createEntryShare, getEntryShare, listMembers, loadSharedEntry, NOT_INVITED, removeMember, shareUrl, stopEntryShare, type Member, type SharedMedia } from '../cloud/sharing';
import { myRequests, removeRequest, requestInvite, useAdmin, type InviteRequest } from '../cloud/admin';
import type { LocalJournal } from '../cloud/sync';
import { db, type Entry } from '../db';
import { fmtDay, moodFor } from '../util';
import { Icon } from './Icon';
import { AboutBox, APP_NAME } from './About';
import { Linkified } from './Linkified';
import { askSure } from './Confirm';

export const errText = (e: unknown) => (e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e));

// ─── #/s/<token>: someone opened a shared link ─────────────────────────────

export function SharedEntryPage({ token }: { token: string }) {
  const [data, setData] = useState<{ entry: Entry; media: SharedMedia[]; by?: Person } | null | undefined>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!cloudConfigured) return setData(null);
    loadSharedEntry(token).then(setData, (e) => setError(errText(e)));
  }, [token]);

  if (error) return <SharedFrame><p className="muted center">Could not open this entry: {error}</p></SharedFrame>;
  if (data === undefined) return <SharedFrame><p className="muted center">Opening…</p></SharedFrame>;
  if (data === null) return <SharedFrame><p className="muted center">This link no longer works. The person who shared it may have stopped sharing.</p></SharedFrame>;
  const e = data.entry;
  const mood = moodFor(e.mood);
  const by = data.by;
  return (
    <SharedFrame>
      {by && (
        <div className="shared-by">
          <PersonIcon person={by} id={by.id} size="big" />
          <div>
            <div className="muted small">Shared by</div>
            <strong>{nameOf(by)}</strong>
            {by.email && <div className="muted small">{by.email}</div>}
          </div>
        </div>
      )}
      <div className="entry-view">
        <div className="entry-date">{fmtDay(e.date)}</div>
        {e.prompt && <div className="prompt-card">{e.prompt}</div>}
        {data.media.length > 0 && (
          <div className={`media-grid n${Math.min(data.media.length, 4)}`}>
            {data.media.map((m) => (
              <div key={m.id} className={`tile tile-${m.kind}`}>
                {m.kind === 'video' ? <video src={m.url} controls preload="metadata" />
                  : m.kind === 'audio' ? <div className="tile-audio-inner"><Icon name="mic" className="audio-mark" /><audio src={m.url} controls /></div>
                  : <a href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={m.caption ?? ''} /></a>}
                {m.caption && <span className="tile-caption">{m.caption}</span>}
              </div>
            ))}
          </div>
        )}
        {e.title && <h1 className="entry-title"><Linkified text={e.title} /></h1>}
        <div className="entry-body">{e.body.split(/\n{2,}/).map((p, i) => <p key={i}><Linkified text={p} /></p>)}</div>
        <div className="entry-footer">
          {e.place && <span><Icon name="pin" className="inline-icon" /> {e.place.name}</span>}
          {mood && <span>{mood.emoji} {mood.label}</span>}
        </div>
      </div>
      <p className="muted small center">Shared from a private journal. Only people with this link can see it.</p>
    </SharedFrame>
  );
}

/** The shared link page: the app's name and logo on top, an About link at the bottom. */
function SharedFrame({ children }: { children: React.ReactNode }) {
  const [about, setAbout] = useState(false);
  return (
    <div className="shared-page">
      <a className="shared-brand" href="./"><img src="./icon.svg" alt="" /> {APP_NAME}</a>
      {children}
      <p className="center small shared-join">
        Do you want to join {APP_NAME}? Send your request to{' '}
        <a href="mailto:poquitoware@gmail.com?subject=Join%20Paul%20Remembers">poquitoware@gmail.com</a>. Include your name and location.
      </p>
      <p className="center small shared-about">
        <button className="link-btn" onClick={() => setAbout(true)}>About {APP_NAME}</button>
      </p>
      {about && <AboutBox onClose={() => setAbout(false)} />}
    </div>
  );
}

// ─── Share button on an entry ──────────────────────────────────────────────

export function ShareEntryButton({ entry }: { entry: Entry }) {
  const cloud = useCloud();
  const journal = useLiveQuery(() => db.journals.get(entry.journalId) as Promise<LocalJournal | undefined>, [entry.journalId]);
  const [open, setOpen] = useState(false);
  if (!cloud.user || (journal?.role && journal.role !== 'owner')) return null;
  return (
    <>
      <button className="btn ghost icon-tile" onClick={() => setOpen(true)} title="Share" aria-label="Share"><Icon name="share" /></button>
      {open && <ShareEntryDialog entryId={entry.id} onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareEntryDialog({ entryId, onClose }: { entryId: string; onClose: () => void }) {
  const [token, setToken] = useState<string | null | undefined>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    getEntryShare(entryId).then(setToken, (e) => (setToken(null), setMsg(errText(e))));
  }, [entryId]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg('');
    try {
      await fn();
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const url = token ? shareUrl(token) : '';
  return (
    <Dialog title="Share this entry" onClose={onClose}>
      {token === undefined ? <p className="muted">Checking…</p> : token ? (
        <>
          <p className="muted">Anyone with this link can read this entry and see its photos. They do not need an account, and they cannot see anything else in your journal.</p>
          <div className="row">
            <input className="text-input grow" readOnly value={url} onFocus={(e) => e.target.select()} />
            <button className="btn primary" onClick={() => navigator.clipboard.writeText(url).then(() => setMsg('Link copied.'))}>Copy link</button>
          </div>
          {'share' in navigator && <button className="btn" onClick={() => navigator.share({ url }).catch(() => {})}>Share…</button>}
          <button className="btn ghost danger" disabled={busy} onClick={async () => {
            if (!(await askSure({
              message: 'Turn off the link to this entry? Anyone who has it will no longer be able to read it.',
              yes: 'Yes, stop sharing',
              note: 'If you share this entry again, it gets a new link.',
            }))) return;
            await run(async () => { await stopEntryShare(entryId); setToken(null); setMsg('The link no longer works.'); });
          }}>Stop sharing</button>
        </>
      ) : (
        <>
          <p className="muted">Create a private link to this one entry. Anyone you send it to can read it without an account. You can turn the link off at any time.</p>
          <button className="btn primary" disabled={busy} onClick={() => run(async () => setToken(await createEntryShare(entryId)))}>{busy ? 'Creating…' : 'Create link'}</button>
        </>
      )}
      {msg && <p className="small">{msg}</p>}
    </Dialog>
  );
}

// ─── Sharing whole journals (Settings) ─────────────────────────────────────

type Sender = 'gmail' | 'outlook' | 'yahoo' | 'app' | 'copy';
const SENDERS: { id: Sender; label: string }[] = [
  { id: 'gmail', label: 'Gmail' },
  { id: 'outlook', label: 'Outlook.com' },
  { id: 'yahoo', label: 'Yahoo Mail' },
  { id: 'app', label: 'My email app' },
  { id: 'copy', label: 'Copy invite (to paste anywhere)' },
];
const LAST_SENDER = 'pr.inviteSender';

function senderLink(id: Sender, to: string, subject: string, body: string): string | null {
  const t = encodeURIComponent(to), s = encodeURIComponent(subject), b = encodeURIComponent(body);
  switch (id) {
    case 'gmail': return `https://mail.google.com/mail/?view=cm&fs=1&to=${t}&su=${s}${body ? `&body=${b}` : ''}`;
    case 'outlook': return `https://outlook.live.com/mail/0/deeplink/compose?to=${t}&subject=${s}${body ? `&body=${b}` : ''}`;
    case 'yahoo': return `https://compose.mail.yahoo.com/?to=${t}&subject=${s}${body ? `&body=${b}` : ''}`;
    case 'app': return `mailto:${t}?subject=${s}${body ? `&body=${b}` : ''}`;
    default: return null;
  }
}

/** The name invites are signed with: your name in Paul Remembers, else your Google name. */
export function useMyName() {
  const { user } = useCloud();
  const { byId } = usePeople();
  return (user && byId.get(user.id)?.name) || user?.name;
}

const isTouch = () => matchMedia('(pointer: coarse)').matches;

/**
 * The Send invite button. The app emails the invite straight away (you get a
 * copy, and replies come to you). `autoSend` sends it right after Share or Invite.
 * If it can't be sent, a box explains why and offers the old ways: open it in
 * Gmail (or another) to paste and send yourself, or copy it.
 */
export function SendInvite({ to, mail, journalId, autoSend, onAutoSent, onSent, label = 'Send invite' }: {
  to: string;
  label?: string;
  mail: () => InviteEmail;
  /** The journal being shared, or null for an invite to the app. */
  journalId: string | null;
  autoSend?: boolean;
  onAutoSent?: () => void;
  onSent?: (what: string) => void;
}) {
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [copied, setCopied] = useState(false);

  const send = async () => {
    setSending(true);
    onSent?.('Sending invite…');
    try {
      await sendInviteEmail(to, mail(), journalId);
      onSent?.('Invite sent');
    } catch (e) {
      onSent?.('Invite not sent');
      setFailed(errText(e));
    } finally {
      setSending(false);
    }
  };
  useEffect(() => {
    if (!autoSend) return;
    onAutoSent?.();
    void send();
  }, [autoSend]); // eslint-disable-line react-hooks/exhaustive-deps

  let last: string | null = null;
  try { last = localStorage.getItem(LAST_SENDER); } catch { /* private window */ }
  const ordered = [...SENDERS].sort((x, y) => (y.id === last ? 1 : 0) - (x.id === last ? 1 : 0));
  const paste = isTouch() ? 'press and hold in the message, then select Paste' : 'click in the message and press Ctrl+V';

  const pick = async (id: Sender) => {
    try { localStorage.setItem(LAST_SENDER, id); } catch { /* ignore */ }
    const m = mail();
    if (id === 'copy') {
      if (await copyInvite(m, true)) { setCopied(true); onSent?.('Copied'); }
      else { window.prompt('Copy this invite:', m.text); close(); }
      return;
    }
    // Compose links only take plain text, so the formatted invite (logo, button) goes on
    // the clipboard to paste. If the clipboard is refused, the plain text fills the email instead.
    // Copy first: browsers refuse the clipboard once the new tab has taken focus.
    const ok = await copyInvite(m, false);
    const link = senderLink(id, to, m.subject, ok ? '' : m.text)!;
    if (id === 'app') location.href = link;
    else window.open(link, '_blank', 'noopener');
    onSent?.(`Invite opened in ${SENDERS.find((o) => o.id === id)!.label}`);
    close();
  };

  const close = () => { setFailed(undefined); setCopied(false); };
  return (
    <>
      <button className="btn small ghost" disabled={sending} onClick={send}>{sending ? 'Sending…' : label}</button>
      {failed !== undefined && (
        <Dialog title={`Couldn't send the invite to ${to}`} onClose={close}>
          {copied ? (
            <>
              <p><strong>Copied ✓</strong> Now paste it into an email or text message.</p>
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn primary" onClick={close}>Done</button>
              </div>
            </>
          ) : (
            <>
              <p>{failed}</p>
              <p className="muted small">You can send it yourself instead. Select where to send it from. A new email opens with their address and the subject filled in. The invite is copied for you, so in the new email, {paste}, then send it.</p>
              <div className="invite-senders">
                {ordered.map((o) => (
                  <button key={o.id} className={o.id === last ? 'btn' : 'btn ghost'} onClick={() => pick(o.id)}>{o.label}</button>
                ))}
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}

/** A member's icon and name, once they have signed in at least once. */
function MemberPerson({ person }: { person?: Person }) {
  if (!person) return null;
  return <><span className={`member-person ${person.inactive ? 'inactive' : ''}`}><PersonIcon id={person.id} person={person} /> {nameWithState(person)} ·</span>{' '}</>;
}

/** Tells a journal's list of people to look again (after the Share a journal box adds someone). */
const SHARED_EVENT = 'pr:shared';
function announceShared(journalId: string, email?: string) {
  window.dispatchEvent(new CustomEvent(SHARED_EVENT, { detail: { journalId, email } }));
}

/**
 * Settings → My Journals: the people a journal is shared with, right under it.
 * Each shows whether they've opened it, Can read / Can edit, Send again and Remove.
 * New people are added with the "Share a journal" box (ShareJournalDialog).
 */
export function JournalShares({ journal }: { journal: LocalJournal }) {
  const [members, setMembers] = useState<Member[]>();
  const [msg, setMsg] = useState('');
  const [requests, setRequests] = useState<InviteRequest[]>([]);
  // The person just shared with: their invite is sent by itself.
  const [justAdded, setJustAdded] = useState<string>();
  // "Invite sent" next to each person you've sent one to (this visit).
  const [sent, setSent] = useState<Record<string, string>>({});
  const { byEmail } = usePeople();
  const myName = useMyName();
  const { user } = useCloud();
  const ownerName = user?.email?.split('@')[0] ?? 'Me';
  // Also refresh names and icons, and whether this journal now counts as shared.
  const reload = () => {
    void refreshPeople().catch(() => {});
    void myRequests(journal.id).then(setRequests);
    return listMembers(journal.id).then(setMembers, () => setMembers([]));
  };
  useEffect(() => {
    void reload();
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ journalId: string; email?: string }>).detail;
      if (d.journalId !== journal.id) return;
      void reload().then(() => d.email && setJustAdded(d.email));
    };
    window.addEventListener(SHARED_EVENT, on);
    return () => window.removeEventListener(SHARED_EVENT, on);
  }, [journal.id]);

  const clear = async (r: InviteRequest) => {
    if (r.status === 'waiting' && !(await askSure({
      message: <>Cancel your request to share “{journal.name}” with <strong>{r.email}</strong>?</>,
      yes: 'Yes, cancel request',
      note: 'To ask again, share it with them again.',
    }))) return;
    try {
      await removeRequest(journal.id, r.email);
      await reload();
    } catch (err) {
      setMsg(errText(err));
    }
  };
  const switchRole = async (m: Member, to: Member['role']) => {
    setMsg('');
    setMembers((all) => all?.map((x) => (x.email === m.email ? { ...x, role: to } : x)));
    try {
      await changeMemberRole(journal.id, m.email, to);
    } catch (err) {
      setMsg(`Couldn't change ${m.email}: ${errText(err)}`);
    }
    await reload();
  };
  const asked = requests.filter((r) => !members?.some((m) => m.email === r.email));
  // The people fold under "Shared with N people" (opens by itself for someone just added).
  const [open, toggle] = useFold(`shares-${journal.id}`, !!justAdded);
  if (!members?.length && !asked.length && !msg) return null;
  const n = (members?.length ?? 0) + asked.length;

  return (
    <>
      {n > 0 && (
        <button type="button" className="shares-toggle" aria-expanded={open} onClick={toggle}>
          <span className="fold-chev" aria-hidden>›</span> Shared with {n} {n === 1 ? 'person' : 'people'}
        </button>
      )}
      {open && n > 0 && (
        <div className="journal-shares">
          {members && members.length > 0 && (
            <ul className="plain">
              {members.map((m) => (
                <li key={m.email} className="row">
                  <span className="grow">
                    <MemberPerson person={byEmail.get(m.email.toLowerCase())} />
                    {m.email}{' '}
                    {m.opened_at !== undefined && (m.opened_at
                      ? <span className="pill ok" title={`First opened ${new Date(m.opened_at).toLocaleDateString()}`}>Opened</span>
                      : <span className="pill wait">Not opened yet</span>)}
                    {sent[m.email] && <span className="muted small"> · {sent[m.email]}{/…$|not sent/.test(sent[m.email]) ? '' : ' ✓'}</span>}
                  </span>
                  <select className="text-input small-select" value={m.role} aria-label={`What ${m.email} can do`}
                    onChange={(e) => switchRole(m, e.target.value as Member['role'])}>
                    <option value="viewer">Can read</option>
                    <option value="editor">Can edit</option>
                  </select>
                  <SendInvite to={m.email} journalId={journal.id} label="Send again" autoSend={justAdded === m.email} onAutoSent={() => setJustAdded(undefined)}
                    onSent={(where) => setSent((all) => ({ ...all, [m.email]: where }))}
                    mail={() => journalInvite(`${myName || ownerName} · ${journal.name}`, m.email, m.role, myName, byEmail.has(m.email.toLowerCase()))} />
                  <button className="btn small ghost danger" onClick={async () => {
                    if (!(await askSure({
                      message: <>Stop sharing “{journal.name}” with <strong>{m.email}</strong>? They will no longer see it or anything in it.</>,
                      yes: 'Yes, remove',
                      note: 'To let them back in, you would share it with them again.',
                    }))) return;
                    await removeMember(journal.id, m.email).catch((err) => setMsg(errText(err)));
                    await reload();
                  }}>Remove</button>
                </li>
              ))}
            </ul>
          )}
          {asked.length > 0 && (
            <ul className="plain">
              {asked.map((r) => (
                <li key={r.email} className="row">
                  <span className="grow">
                    {r.email} <span className="muted small">· {r.role === 'editor' ? 'can edit' : 'can read'}</span>{' '}
                    {r.status === 'waiting' ? <span className="pill wait">Waiting for Paul</span> : <span className="pill no">Declined</span>}
                  </span>
                  {r.status === 'waiting'
                    ? <button className="btn small ghost danger" onClick={() => clear(r)}>Cancel request</button>
                    : <button className="btn small ghost" onClick={() => clear(r)}>OK</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {msg && <p className="small">{msg}</p>}
    </>
  );
}

/**
 * The "Share a journal" box: pick the journal, type their email, choose Can read
 * or Can edit, then Send invite. The invite is emailed straight away, and the
 * person shows up under that journal in My Journals.
 */
export function ShareJournalDialog({ journals, initial, onClose }: { journals: LocalJournal[]; initial?: string; onClose: () => void }) {
  const [journalId, setJournalId] = useState(initial ?? journals[0]?.id ?? '');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Member['role']>('viewer');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [outsider, setOutsider] = useState<{ email: string; role: Member['role'] }>();
  const [asked, setAsked] = useState('');
  const { admin } = useAdmin();
  const journal = journals.find((j) => j.id === journalId);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!journal) return;
    setBusy(true);
    setMsg('');
    setOutsider(undefined);
    const who = email.trim().toLowerCase();
    try {
      await addMember(journal.id, who, role);
      announceShared(journal.id, who);
      onClose();
    } catch (err) {
      // Not in the app yet: offer to ask Paul (admins never get here, sharing invites them).
      if (!admin && errText(err) === NOT_INVITED) setOutsider({ email: who, role });
      else setMsg(errText(err));
    } finally {
      setBusy(false);
    }
  };
  const ask = async () => {
    if (!outsider || !journal) return;
    setBusy(true);
    try {
      await requestInvite(journal.id, outsider.email, outsider.role);
      announceShared(journal.id);
      setAsked(`Asked Paul to invite ${outsider.email}. Once he approves, “${journal.name}” is shared with them, and you can press "Send again" next to their name.`);
      setOutsider(undefined);
    } catch (err) {
      setMsg(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Share a journal" onClose={onClose}>
      {asked ? (
        <>
          <p>{asked}</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn primary" onClick={onClose}>Done</button>
          </div>
        </>
      ) : (
        <form className="share-form" onSubmit={send}>
          <label>
            <span className="small">Journal</span>
            <select className="text-input" value={journalId} onChange={(e) => { setJournalId(e.target.value); setOutsider(undefined); }}>
              {journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
            </select>
          </label>
          <label>
            <span className="small">Their email</span>
            <input className="text-input" type="email" required autoFocus placeholder="name@example.com" value={email}
              onChange={(e) => { setEmail(e.target.value); setOutsider(undefined); }} />
          </label>
          <label>
            <span className="small">What they can do</span>
            <select className="text-input" value={role} onChange={(e) => setRole(e.target.value as Member['role'])}>
              <option value="viewer">Can read</option>
              <option value="editor">Can edit</option>
            </select>
          </label>
          <p className="muted small">You can share with people who already use Paul Remembers. The app emails them an invite straight away, and they sign in with that same email address to see it.</p>
          {outsider ? (
            <div className="notice warn">
              <strong>{outsider.email} isn't in Paul Remembers yet.</strong>
              <p className="small">Paul has to invite them first. Ask him, and once he approves, they're invited and this journal is shared with them automatically.</p>
              <div className="row">
                <button type="button" className="btn primary small" disabled={busy} onClick={ask}>Ask Paul to invite them</button>
                <button type="button" className="btn small ghost" onClick={() => setOutsider(undefined)}>Never mind</button>
              </div>
            </div>
          ) : (
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
              <button className="btn primary" disabled={busy || !journal}>{busy ? 'Sending…' : 'Send invite'}</button>
            </div>
          )}
          {msg && <p className="small">{msg}</p>}
        </form>
      )}
    </Dialog>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  // Drawn at the top of the page, so it covers everything even when opened from
  // inside the sidebar (which otherwise kept it underneath the journal list).
  return createPortal(
    <div className="dialog-backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="dialog card pad" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row"><h3 className="grow">{title}</h3><button className="btn ghost small" onClick={onClose} aria-label="Close">×</button></div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
