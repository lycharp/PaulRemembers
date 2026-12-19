import { Fold } from './Fold';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { createJournal, db, isOwnJournal, JOURNAL_COLORS, updateJournal, type Journal } from '../db';
import { JournalDot, useJournals } from '../journals';
import { downloadJournalAgain, useCloud } from '../cloud/cloud';
import { nameOf, nameWithState, usePeople } from '../cloud/people';
import { leaveJournal } from '../cloud/sharing';
import type { LocalJournal } from '../cloud/sync';
import { DeleteJournalDialog } from './DeleteJournal';
import { Icon } from './Icon';
import { PersonIcon } from './People';
import { askSure } from './Confirm';
import { errText, JournalShares, ShareJournalDialog } from './Sharing';

/**
 * "Download again": replace this device's copy of a journal with the account's,
 * for when a photo looks wrong or missing on this device only.
 */
function useDownloadAgain() {
  const [busy, setBusy] = useState<string>();
  const [msg, setMsg] = useState('');
  const run = async (j: Journal) => {
    setMsg('');
    if (!(await askSure({
      message: <>Download “{j.name}” again?</>,
      yes: 'Yes, download again',
      final: false,
      note: 'This device’s copy of this journal is replaced with the one in your account. Nothing changes in your account or on your other devices. It can take a while for a journal with many photos.',
    }))) return;
    setBusy(j.id);
    try {
      await downloadJournalAgain(j.id);
      setMsg(`“${j.name}” was downloaded again from your account.`);
    } catch (err) {
      setMsg(errText(err));
    } finally {
      setBusy(undefined);
    }
  };
  return { busy, msg, run };
}

/**
 * Settings → My Journals (V5): each of your journals, with the people it's
 * shared with right under it, and a "Share a journal" button at the bottom.
 */
export function MyJournalsCard() {
  const journals = useJournals()?.filter(isOwnJournal) as LocalJournal[] | undefined;
  const cloud = useCloud();
  const canShare = !!cloud.user && !cloud.otherAccount;
  const [deleting, setDeleting] = useState<Journal>();
  // Which journal the Share a journal box starts on ('' = the first one); undefined = closed.
  const [sharing, setSharing] = useState<string>();
  const again = useDownloadAgain();
  const counts = useLiveQuery(async () => {
    const m = new Map<string, number>();
    await db.entries.each((e) => m.set(e.journalId, (m.get(e.journalId) ?? 0) + 1));
    return m;
  }, []);
  if (!journals) return null;

  const rename = async (id: string, old: string) => {
    const name = prompt('New name for this journal', old);
    if (name?.trim()) await updateJournal(id, { name: name.trim() });
  };
  const recolor = async (id: string, color?: string) => {
    const i = JOURNAL_COLORS.indexOf(color ?? '');
    await updateJournal(id, { color: JOURNAL_COLORS[(i + 1) % JOURNAL_COLORS.length] });
  };
  const add = async () => {
    const name = prompt('Name for the new journal (for example Travel or Family)');
    if (name?.trim()) await createJournal(name);
  };
  // Orphaned Entries is a holding place, not something to share.
  const shareable = journals.filter((j) => !j.system);

  return (
    <Fold id="my-journals" title="My Journals" summary={`${journals.length} ${journals.length === 1 ? 'journal' : 'journals'}`}>
      <p className="muted">Keep separate journals, like Personal, Travel or Family. Every entry belongs to one journal; you can move an entry by editing it.{canShare && ' The people you share a journal with are listed under it.'}</p>
      <ul className="journal-manage">
        {journals.map((j) => (
          <li key={j.id}>
            <div className="jm-row">
              <button className="color-btn" title="Change colour" onClick={() => recolor(j.id, j.color)}><JournalDot color={j.color} /></button>
              <span className="jm-name">{j.name}</span>
              <span className="muted small">{counts ? ((n) => `${n} ${n === 1 ? 'entry' : 'entries'}`)(counts.get(j.id) ?? 0) : '…'}</span>
            </div>
            <div className="jm-actions">
              {canShare && !j.system && <button className="btn small ghost" onClick={() => setSharing(j.id)}><Icon name="share" className="inline-icon" /> Share</button>}
              <button className="btn small ghost" onClick={() => rename(j.id, j.name)}>Rename</button>
              {canShare && <button className="btn small ghost" disabled={!!again.busy} onClick={() => again.run(j)}>{again.busy === j.id ? 'Downloading…' : 'Download again'}</button>}
              {journals.length > 1 && <button className="btn small ghost danger" onClick={() => setDeleting(j)}>Delete</button>}
            </div>
            {canShare && <JournalShares journal={j} />}
          </li>
        ))}
      </ul>
      {again.msg && <p className="small">{again.msg}</p>}
      <div className="row">
        <button className="btn" onClick={add}><Icon name="plus" className="inline-icon" /> New journal</button>
        {canShare && shareable.length > 0 && <button className="btn" onClick={() => setSharing('')}><Icon name="share" className="inline-icon" /> Share a journal</button>}
      </div>
      {deleting && counts && (
        <DeleteJournalDialog journal={deleting} journals={journals} entries={counts.get(deleting.id) ?? 0} onClose={() => setDeleting(undefined)} />
      )}
      {sharing !== undefined && (
        <ShareJournalDialog journals={shareable} initial={sharing || undefined} onClose={() => setSharing(undefined)} />
      )}
    </Fold>
  );
}

/** Settings → Shared Journals (V5): journals other people shared with you, with Leave. */
export function SharedJournalsCard() {
  const cloud = useCloud();
  const { byEmail } = usePeople();
  const shared = useLiveQuery(async () => (await db.journals.toArray() as LocalJournal[]).filter((j) => !isOwnJournal(j)), []);
  const [msg, setMsg] = useState('');
  const again = useDownloadAgain();
  if (!cloud.user || cloud.otherAccount || !shared) return null;

  const leave = async (j: LocalJournal, owner: string) => {
    setMsg('');
    if (!(await askSure({
      message: <>Leave “{j.name}”? It will disappear from Paul Remembers on all your devices.</>,
      yes: 'Yes, leave',
      note: `To see it again, ${owner} would have to share it with you again.`,
    }))) return;
    try {
      await leaveJournal(j.id, cloud.user!.email ?? '');
      setMsg(`You left “${j.name}”.`);
    } catch (err) {
      setMsg(errText(err));
    }
  };

  return (
    <Fold id="shared-journals" title="Shared Journals" summary={shared.length ? `${shared.length} ${shared.length === 1 ? 'journal' : 'journals'}` : 'None yet'}>
      {shared.length === 0 ? (
        <p className="muted">When someone shares a journal with you, it shows up here and in your list of journals.</p>
      ) : (
        <>
          <p className="muted">Journals other people have shared with you. Only the owner can rename or delete them.</p>
          <ul className="journal-manage">
            {shared.map((j) => {
              const person = j.ownerEmail ? byEmail.get(j.ownerEmail.toLowerCase()) : undefined;
              const owner = person ? nameOf(person) : j.ownerEmail ?? 'the owner';
              const ownerShown = person ? nameWithState(person) : owner;
              return (
                <li key={j.id}>
                  <div className="jm-row">
                    <span className="color-btn" aria-hidden><JournalDot color={j.color} /></span>
                    <span className="jm-name">{j.name}</span>
                    <span className="muted small">You can {j.role === 'editor' ? 'edit' : 'read'}</span>
                  </div>
                  <div className="jm-actions">
                    <span className={`grow muted small member-person ${person?.inactive ? 'inactive' : ''}`}>
                      From {person && <PersonIcon id={person.id} person={person} />} {ownerShown}
                    </span>
                    <button className="btn small ghost" disabled={!!again.busy} onClick={() => again.run(j)}>{again.busy === j.id ? 'Downloading…' : 'Download again'}</button>
                    <button className="btn small ghost danger" onClick={() => leave(j, owner)}>Leave</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {msg && <p className="small">{msg}</p>}
      {again.msg && <p className="small">{again.msg}</p>}
    </Fold>
  );
}
