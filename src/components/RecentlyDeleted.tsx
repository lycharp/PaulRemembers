import { Fold } from './Fold';
import { useCallback, useEffect, useState } from 'react';
import { useCloud } from '../cloud/cloud';
import { nameWithState, usePeople } from '../cloud/people';
import { daysLeft, eraseDeleted, listDeleted, restoreDeleted, useKeepDays, type Deleted } from '../cloud/trash';
import { useJournals } from '../journals';
import { fmtShort } from '../util';
import { askSure } from './Confirm';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Settings → Recently deleted: journals and entries deleted in the last 30
 * days, with Restore and Delete now. Signed in only (they wait online).
 */
export function RecentlyDeletedCard() {
  const cloud = useCloud();
  const signedIn = !!cloud.user && !cloud.otherAccount;
  const journals = useJournals();
  const { byId } = usePeople();
  const keep = useKeepDays();
  const [list, setList] = useState<Awaited<ReturnType<typeof listDeleted>> | undefined>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();

  const load = useCallback(async () => {
    try {
      setList(await listDeleted());
    } catch {
      setMsg({ ok: false, text: "Couldn't load Recently deleted. Check you're online and try again." });
    }
  }, []);
  // Load when opened, and again after each sync (something may have just been deleted).
  useEffect(() => {
    if (signedIn && open && !cloud.syncing) void load();
  }, [signedIn, open, cloud.syncing, load]);

  if (!signedIn) return null;
  const items = list?.items ?? [];

  const journalName = (d: Deleted) =>
    journals?.find((j) => j.id === d.journalId)?.name ?? list?.journalNames.get(d.journalId) ?? 'a journal';
  const label = (d: Deleted) => (d.kind === 'journal' ? `the journal “${d.title}”` : d.title ? `“${d.title}”` : 'this entry');
  const whoDeleted = (d: Deleted) => (d.deletedBy && d.deletedBy !== cloud.user?.id ? ` by ${nameWithState(byId.get(d.deletedBy))}` : '');

  const act = async (d: Deleted, what: 'restore' | 'erase') => {
    if (what === 'erase' && !(await askSure({
      message: `Delete ${label(d)} for good now, instead of in ${daysLeft(d.deletedAt, keep)} ${daysLeft(d.deletedAt, keep) === 1 ? 'day' : 'days'}?${d.kind === 'journal' && d.entries ? ` Its ${plural(d.entries, 'entry', 'entries')} go too.` : ''}`,
      yes: 'Yes, delete for good',
    }))) return;
    setBusy(`${d.kind}:${d.id}`);
    setMsg(undefined);
    try {
      if (what === 'restore') {
        await restoreDeleted(d);
        setMsg({ ok: true, text: `Brought back ${label(d)}${d.kind === 'journal' ? ', with its sharing, comments and reactions' : ''}. It will appear on your other devices the next time they sync.` });
      } else {
        await eraseDeleted(d);
        setMsg({ ok: true, text: `Deleted ${label(d)} for good.` });
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy('');
      await load();
    }
  };

  return (
    <Fold id="recently-deleted" title="Recently deleted" summary={`Kept ${keep} days`}>
      <p className="muted">Journals and entries you delete wait here for {keep} days, with their photos, videos and recordings. Then they are deleted for good.</p>
      {!open ? (
        <div className="row">
          <button className="btn" onClick={() => setOpen(true)}>Show recently deleted</button>
        </div>
      ) : list === undefined ? (
        <p className="muted">Loading…</p>
      ) : list === null ? (
        <p className="muted">This needs an update to the online database first.</p>
      ) : !items.length ? (
        <p className="muted">Nothing deleted in the last {keep} days.</p>
      ) : (
        <ul className="trash-list">
          {items.map((d) => {
            const key = `${d.kind}:${d.id}`;
            const left = daysLeft(d.deletedAt, keep);
            return (
              <li key={key}>
                <div className="grow">
                  <strong>{d.kind === 'journal' ? `Journal: ${d.title}` : d.title || (d.date ? fmtShort(d.date) : 'Untitled entry')}</strong>
                  <div className="muted small">
                    {d.kind === 'journal'
                      ? `${plural(d.entries, 'entry', 'entries')}${d.files ? `, ${plural(d.files, 'photo or recording', 'photos and recordings')}` : ''}${d.sharedWith ? ` · shared with ${plural(d.sharedWith, 'person', 'people')}` : ''}`
                      : `${d.title && d.date ? `${fmtShort(d.date)} · ` : ''}in ${journalName(d)}${d.files ? ` · ${plural(d.files, 'photo or recording', 'photos and recordings')}` : ''}`}
                  </div>
                  <div className="muted small">{d.fromBackup ? `From the backup of ${fmtShort(new Date(`${d.fromBackup}T12:00:00`).getTime())}` : `Deleted ${fmtShort(new Date(d.deletedAt).getTime())}${whoDeleted(d)}`} · gone in {plural(left, 'day')}</div>
                </div>
                <div className="row nowrap">
                  <button className="btn small primary" disabled={!!busy} onClick={() => act(d, 'restore')}>{busy === key ? 'Restoring…' : 'Restore'}</button>
                  <button className="btn small ghost danger" disabled={!!busy} onClick={() => act(d, 'erase')}>Delete now</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {msg && <div className={`notice ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</div>}
    </Fold>
  );
}
