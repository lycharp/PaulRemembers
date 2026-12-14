import { Fold } from './Fold';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { JOURNAL_COLORS, type Entry, type Journal } from '../db';
import { signOut, useCloud } from '../cloud/cloud';
import { go } from '../util';
import { defaultIcon, nameOf, nameWithState, saveProfile, usePeople, type Person } from '../cloud/people';

/** One person's icon: their emoji, or a coloured circle with their initial. */
export function PersonIcon({ person, id, size = 'small' }: { person?: Person; id: string; size?: 'small' | 'big' }) {
  const icon = person?.icon || defaultIcon(id);
  const name = nameWithState(person);
  const off = person?.inactive ? ' inactive' : '';
  if (icon.startsWith('color:')) {
    return (
      <span className={`person-icon letter ${size}${off}`} style={{ background: icon.slice(6) }} title={name} aria-label={name} role="img">
        {nameOf(person).charAt(0).toUpperCase()}
      </span>
    );
  }
  return <span className={`person-icon emoji ${size}${off}`} title={name} aria-label={name} role="img">{icon}</span>;
}

/**
 * One line that never wraps: `lead` (words or a journal's name), then people.
 * Shows each person's icon and name if everything fits; if not, just their
 * icons; if those don't all fit either, as many as fit and then "…". Only
 * when no icons are left does the journal's name itself get cut short.
 */
export function FitLine({ lead, people, className = '' }: { lead?: ReactNode; people: Person[]; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const all = people.length;
  const [fit, setFit] = useState({ names: true, n: all });
  const [width, setWidth] = useState(0);
  // Start again with everything showing when the people or the room change.
  const key = `${people.map((p) => `${p.id}:${p.name ?? ''}:${p.icon ?? ''}:${p.inactive ? 1 : 0}`).join('|')}@${width}`;
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    setFit({ names: true, n: all });
  }
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    if (fit.names && all > 0) setFit({ names: false, n: all });
    else if (fit.n > 0) setFit({ names: false, n: fit.n - 1 });
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={`fit-line ${fit.n === 0 ? 'squeeze' : ''} ${className}`}>
      {lead}
      {all > 0 && (
        <span className="fit-people">
          {people.slice(0, fit.n).map((p, i) => (
            <span key={p.id} className={`fit-person ${p.inactive ? 'inactive' : ''}`} title={p.inactive ? nameWithState(p) : undefined}>
              <PersonIcon id={p.id} person={p} />
              {fit.names && <span>{nameOf(p)}{i < all - 1 ? ' ·' : ''}</span>}
            </span>
          ))}
          {fit.n < all && <span className="fit-more" title={people.map((p) => nameWithState(p)).join(', ')}>…</span>}
        </span>
      )}
    </div>
  );
}

/**
 * The row of icons on an entry in a shared journal: whoever wrote it first,
 * then each new person who changed it. Nothing shows in a private journal.
 * With `tappable`, pressing an icon shows that person's name (phones have no hover).
 */
export function Contributors({ entry, journal, tappable }: { entry: Entry; journal?: Journal; tappable?: boolean }) {
  const { byId, isShared } = usePeople();
  const [shown, setShown] = useState<string>();
  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(undefined), 3000);
    return () => clearTimeout(t);
  }, [shown]);
  const ids = entry.contributors ?? [];
  if (!ids.length || !isShared(journal)) return null;
  return (
    <span className="contributors">
      {ids.map((id) =>
        tappable ? (
          <button key={id} type="button" className="person-btn" onClick={() => setShown(shown === id ? undefined : id)}>
            <PersonIcon id={id} person={byId.get(id)} />
          </button>
        ) : (
          <PersonIcon key={id} id={id} person={byId.get(id)} />
        )
      )}
      {shown && <span className="contributor-name">{nameWithState(byId.get(shown))}</span>}
    </span>
  );
}

const EMOJI = ['😀', '😎', '🤓', '🥳', '🤠', '👻', '🤖', '👽', '🐻', '🐶', '🐱', '🦊', '🐼', '🐸', '🦉', '🐢', '🦄', '🐝', '🌵', '🌻', '🌈', '⭐', '🔥', '🍀', '🎸', '⚽', '☕', '🍕', '🚀', '❤️'];

/**
 * Everyone must pick a name and an icon. True once the people list has loaded
 * (so you are in it) and yours is missing either one. If the online database
 * isn't updated yet, or this device has never loaded the list, it stays false
 * so nobody is locked out.
 */
export function useNeedsProfile() {
  const { user, otherAccount } = useCloud();
  const { byId } = usePeople();
  const me = user ? byId.get(user.id) : undefined;
  return !!me && !otherAccount && (!me.name || !me.icon);
}

/**
 * Settings and Account: the name and icon other people see on entries you write
 * in shared journals. With `required`, it's the welcome screen everyone fills in
 * before using the app: both a name and an icon must be chosen.
 */
export function ProfileCard({ required }: { required?: boolean }) {
  const { user } = useCloud();
  const { byId } = usePeople();
  const me = user ? byId.get(user.id) : undefined;
  const [name, setName] = useState<string>();
  const [icon, setIcon] = useState<string>();
  const [own, setOwn] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const shownName = name ?? me?.name ?? '';
  const shownIcon = icon ?? me?.icon ?? (required ? '' : defaultIcon(user.id));
  const missing = !shownName.trim() ? 'Type your name' : !shownIcon ? 'Select an icon' : '';
  const preview: Person = { id: user.id, email: user.email, name: shownName || undefined, icon: shownIcon || defaultIcon(user.id) };
  const pick = (i: string) => {
    setIcon(i);
    setMsg('');
  };

  const save = async () => {
    setBusy(true);
    setMsg('');
    try {
      await saveProfile(shownName, shownIcon || defaultIcon(user.id));
      setName(undefined);
      setIcon(undefined);
      setMsg('Saved. People you share journals with will see it after their next sync.');
      // The welcome screen is done: start on the Journal.
      if (required) go('/');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const body = (
    <>
      {required ? (
        <>
          <h2>Welcome! Pick your name and icon</h2>
          <p className="muted">In shared journals, each entry shows the icons of everyone who wrote or changed it, so people know who wrote what. Type your name, select an icon, then press Save. You can change them any time in Account.</p>
        </>
      ) : (
        <p className="muted">In shared journals, each entry shows the icons of everyone who wrote or changed it, in order. Pick how you appear.</p>
      )}
      <div className="profile-preview">
        {required && !shownIcon ? <span className="person-icon big no-icon" aria-label="No icon yet" role="img">?</span> : <PersonIcon id={user.id} person={preview} size="big" />}
        <input className="text-input grow" placeholder={user.email?.split('@')[0] ?? 'Your name'} maxLength={40} value={shownName}
          onChange={(e) => { setName(e.target.value); setMsg(''); }} aria-label="Your name" />
      </div>
      <div className="icon-choices" role="group" aria-label="Pick an icon">
        {JOURNAL_COLORS.map((c) => (
          <button key={c} type="button" className={`icon-choice ${shownIcon === `color:${c}` ? 'on' : ''}`} onClick={() => pick(`color:${c}`)} title="Coloured circle with your initial">
            <PersonIcon id={user.id} person={{ ...preview, icon: `color:${c}` }} />
          </button>
        ))}
        {EMOJI.map((e) => (
          <button key={e} type="button" className={`icon-choice ${shownIcon === e ? 'on' : ''}`} onClick={() => pick(e)}>
            <PersonIcon id={user.id} person={{ ...preview, icon: e }} />
          </button>
        ))}
      </div>
      <div className="row">
        <input className="text-input" style={{ width: '9em' }} placeholder="Or type any emoji" value={own}
          onChange={(e) => {
            setOwn(e.target.value);
            // Keep just the first emoji (or character) typed or pasted.
            const first = [...new Intl.Segmenter().segment(e.target.value.trim())][0]?.segment;
            if (first) pick(first);
          }} aria-label="Type any emoji" />
        <button className="btn primary" onClick={save} disabled={busy || (required && !!missing)}>Save</button>
        {required && missing && <span className="muted small">{missing}</span>}
      </div>
      {msg && <p className="small">{msg}</p>}
      {required && <p className="small"><button className="link" onClick={() => void signOut(true)}>Sign out</button></p>}
    </>
  );
  if (required) return <section className="card pad profile-required">{body}</section>;
  const saved: Person = { id: user.id, email: user.email, name: me?.name, icon: me?.icon ?? defaultIcon(user.id) };
  return (
    <Fold id="profile" title="Your name and icon" summary={<span className="member-person"><PersonIcon id={user.id} person={saved} /> {me?.name || ''}</span>}>
      {body}
    </Fold>
  );
}
