import type { Entry } from '../db';
import { fmtShort, fmtTime } from '../util';
import { nameOf, usePeople } from '../cloud/people';
import { cloudUser } from '../cloud/cloud';
import { Dialog } from './Sharing';

// Two people (or one person on two devices) editing the same entry at once.
// The entry page notes what the entry looked like when you started editing. If
// a sync brings in someone else's change before you save, a bar says so, and
// Save asks which version to keep instead of silently replacing theirs.

/** Fields that are not the writing itself: changing them is not a clash. */
const NOT_CONTENT = new Set(['bookmarked', 'updatedAt', 'contributors', 'editedBy']);

/** The entry's writing as text, the same whatever order its fields come in (the online copy reorders them). */
export function contentKey(e: Entry): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sort)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort().map((k) => [k, sort((v as Record<string, unknown>)[k])]))
        : v;
  const top = Object.fromEntries(Object.entries(e).filter(([k]) => !NOT_CONTENT.has(k)));
  return JSON.stringify(sort(top));
}

/** "Ann", "You (on another device)" or "Someone" (an older version of the app saved it). */
function useWho(e: Entry) {
  const { byId } = usePeople();
  if (!e.editedBy) return { name: 'Someone', you: false };
  if (e.editedBy === cloudUser()?.id) return { name: 'You', you: true };
  return { name: nameOf(byId.get(e.editedBy)), you: false };
}

/** "10:05 AM", or "Mon, Dec 15 at 10:05 AM" when it wasn't today. */
const when = (ms: number) =>
  new Date(ms).toDateString() === new Date().toDateString() ? fmtTime(ms) : `${fmtShort(ms)} at ${fmtTime(ms)}`;

/** The bar at the top of the entry while you edit, once someone else has saved it. */
export function ClashBar({ theirs }: { theirs: Entry | null }) {
  if (theirs === null)
    return (
      <div className="notice warn clash-bar" role="status">
        <p><strong>This entry was deleted while you were editing.</strong> When you select Save, you can choose to bring it back with your changes.</p>
      </div>
    );
  return <ChangedBar theirs={theirs} />;
}

function ChangedBar({ theirs }: { theirs: Entry }) {
  const who = useWho(theirs);
  return (
    <div className="notice warn clash-bar" role="status">
      <p>
        <strong>{who.you ? 'You changed this entry on another device' : `${who.name} changed this entry`} at {when(theirs.updatedAt)} while you were editing.</strong>{' '}
        When you select Save, you can choose which version to keep.
      </p>
    </div>
  );
}

export type ClashChoice = 'mine' | 'theirs' | 'copy';

/** Asked on Save when the entry changed (or was deleted) since you started editing. */
export function ClashDialog({ theirs, myTitle, onChoose, onClose }: {
  theirs: Entry | null;
  myTitle: string;
  onChoose: (c: ClashChoice) => void;
  onClose: () => void;
}) {
  if (theirs === null)
    return (
      <Dialog title="This entry was deleted" onClose={onClose}>
        <p className="muted">Someone deleted this entry while you were editing it.</p>
        <div className="clash-options">
          <ClashOption label="Save mine anyway" note="Brings the entry back, with your changes." primary onClick={() => onChoose('mine')} />
          <ClashOption label="Don't save" note="Your changes are thrown away and the entry stays deleted." onClick={() => onChoose('theirs')} />
        </div>
        <div className="row"><button className="btn ghost" onClick={onClose}>Keep editing</button></div>
      </Dialog>
    );
  return <ChangedDialog theirs={theirs} myTitle={myTitle} onChoose={onChoose} onClose={onClose} />;
}

function ChangedDialog({ theirs, myTitle, onChoose, onClose }: { theirs: Entry; myTitle: string; onChoose: (c: ClashChoice) => void; onClose: () => void }) {
  const who = useWho(theirs);
  const their = who.you ? 'the other' : who.name === 'Someone' ? 'their' : `${who.name}'s`;
  const preview = theirs.body.trim().replace(/\s+/g, ' ');
  return (
    <Dialog title={who.you ? 'You changed this entry on another device' : `${who.name} changed this entry too`} onClose={onClose}>
      <p className="muted">
        {who.you ? 'Another of your devices' : who.name} saved changes at {when(theirs.updatedAt)} while you were editing. Which version do you want to keep?
      </p>
      <div className="clash-theirs">
        <div className="small muted">{who.you ? 'The other version' : `${who.name === 'Someone' ? 'Their' : `${who.name}'s`} version`}</div>
        <strong>{theirs.title || 'No title'}</strong>
        {preview && <div className="small">{preview.length > 160 ? `${preview.slice(0, 160)}…` : preview}</div>}
      </div>
      <div className="clash-options">
        <ClashOption label="Keep mine" note={`Your version replaces ${who.you ? 'the other one' : 'theirs'}.`} primary onClick={() => onChoose('mine')} />
        <ClashOption label={`Use ${their} version`} note="Your changes are thrown away." onClick={() => onChoose('theirs')} />
        <ClashOption label="Keep both" note={`${who.you ? 'The other version' : 'Theirs'} stays. Yours is saved as a separate entry, "${myTitle} (my copy)".`} onClick={() => onChoose('copy')} />
      </div>
      <div className="row"><button className="btn ghost" onClick={onClose}>Keep editing</button></div>
    </Dialog>
  );
}

function ClashOption({ label, note, primary, onClick }: { label: string; note: string; primary?: boolean; onClick: () => void }) {
  return (
    <div className="clash-option">
      <button className={`btn ${primary ? 'primary' : ''}`} onClick={onClick}>{label}</button>
      <span className="small muted">{note}</span>
    </div>
  );
}
