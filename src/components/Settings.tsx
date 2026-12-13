import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { readTextSize, setTextSize, TEXT_SIZES, type TextSize } from '../textSize';
import { db, getSetting, setSetting } from '../db';
import { sha256 } from '../util';
import { APP_VERSION, PoquitoBadge } from './About';
import { Fold } from './Fold';
import { useAdmin } from '../cloud/admin';
import { EraseCard } from './EraseCard';
import { RecentlyDeletedCard } from './RecentlyDeleted';
import { InstallCard } from './Install';
import { BackupCard } from './BackupCard';
import { askSure } from './Confirm';
import { MyJournalsCard, SharedJournalsCard } from './MyJournals';
import { Icon, type IconName } from './Icon';

/** A card that opens another page (V5: Insights from Account, Import from Settings). */
export function LinkCard({ href, icon, title, text }: { href: string; icon: IconName; title: string; text: string }) {
  return (
    <a className="card pad admin-link" href={href}>
      <Icon name={icon} className="link-card-icon" />
      <span className="grow">
        <h3 style={{ margin: 0 }}>{title}</h3>
        <span className="muted small">{text}</span>
      </span>
      <span aria-hidden>›</span>
    </a>
  );
}

/** V5: Account & Sync, Your name and icon, Appearance and Lock live on the Account page. */
export function Settings() {
  return (
    <div className="settings">
      <h1>Settings</h1>

      <AdminLinkCard />
      <MyJournalsCard />
      <SharedJournalsCard />

      <BackupCard />
      <LinkCard href="#/import" icon="import" title="Import" text="Bring in entries exported from Apple's Journal app on your iPhone. Entries you already have are skipped." />

      <InstallCard />

      <RecentlyDeletedCard />
      <EraseCard />

      <Fold id="about" title="About" summary={`Version ${APP_VERSION}`}>
        <PoquitoBadge />
      </Fold>
    </div>
  );
}

/** Account → Lock: a passcode for this device. */
export function LockCard({ onLock }: { onLock: () => void }) {
  const [msg, setMsg] = useState('');
  const hasPass = useLiveQuery(async () => !!(await getSetting<string>('passcode')), []);

  const setPasscode = async () => {
    const a = prompt('Choose a passcode (at least 4 characters)');
    if (!a) return;
    if (a.length < 4) return alert('Passcode must be at least 4 characters.');
    if (prompt('Enter it again') !== a) return alert('Passcodes did not match.');
    await setSetting('passcode', await sha256(a));
    setMsg('Passcode set. Paul Remembers will ask for it each time it opens on this device.');
  };

  return (
    <Fold id="lock" title="Lock" summary={hasPass === undefined ? undefined : hasPass ? 'On' : 'Off'}>
      <p className="muted">Ask for a passcode when Paul Remembers opens on this device. It covers all your journals. This keeps casual eyes out; it does not encrypt the data.</p>
      <div className="row">
        <button className="btn" onClick={setPasscode}>{hasPass ? 'Change passcode' : 'Set passcode'}</button>
        {hasPass && (
          <>
            <button className="btn" onClick={onLock}>Lock now</button>
            <button className="btn ghost danger" onClick={async () => {
              if (!(await askSure({ message: 'Remove the passcode? Paul Remembers will open on this device without asking for it.', yes: 'Yes, remove passcode', note: 'To lock it again, set a new passcode.' }))) return;
              await db.settings.delete('passcode');
              setMsg('Passcode removed.');
            }}>Remove passcode</button>
          </>
        )}
      </div>
      {msg && <div className="notice ok">{msg}</div>}
    </Fold>
  );
}

/** Admins only: the way to the Admin page (on phones it isn't in the bottom bar). */
function AdminLinkCard() {
  const { admin, waiting } = useAdmin();
  if (!admin) return null;
  return (
    <a className="card pad admin-link" href="#/admin">
      <span className="grow">
        <h3 style={{ margin: 0 }}>Admin {waiting > 0 && <span className="count-dot">{waiting}</span>}</h3>
        <span className="muted small">People, invites, sharing and usage. Only admins see this.</span>
      </span>
      <span aria-hidden>›</span>
    </a>
  );
}

type Theme = 'auto' | 'light' | 'dark';
const THEMES: [Theme, string][] = [['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']];

function readTheme(): Theme {
  try {
    const t = localStorage.getItem('pr.theme');
    return t === 'light' || t === 'dark' ? t : 'auto';
  } catch {
    return 'auto';
  }
}

/** The Automatic / Light / Dark buttons. Saved on this device only. Also used in the "What's new" pop-up. */
export function ThemeChoices({ onChange }: { onChange?: (t: Theme) => void } = {}) {
  const [theme, setTheme] = useState<Theme>(readTheme);
  const pick = (t: Theme) => {
    setTheme(t);
    try {
      if (t === 'auto') localStorage.removeItem('pr.theme');
      else localStorage.setItem('pr.theme', t);
    } catch {
      /* storage blocked: still changes it until the app closes */
    }
    if (t === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
    onChange?.(t);
  };
  return (
    <div className="chips" role="radiogroup" aria-label="Appearance">
      {THEMES.map(([t, name]) => (
        <button key={t} role="radio" aria-checked={theme === t} className={`chip ${theme === t ? 'on' : ''}`} onClick={() => pick(t)}>{name}</button>
      ))}
    </div>
  );
}

/** Light, Dark or Automatic (follows the phone or computer). Saved on this device only. */
export function AppearanceCard() {
  const [theme, setTheme] = useState<Theme>(readTheme);
  return (
    <Fold id="appearance" title="Appearance" summary={THEMES.find(([t]) => t === theme)?.[1]}>
      <p className="muted">Automatic matches your phone or computer. This is saved on this device only.</p>
      <ThemeChoices onChange={setTheme} />
    </Fold>
  );
}

/** The Automatic / Normal / Large / Larger / Largest buttons. Also used in the "What's new" pop-up. */
export function TextSizeChoices({ onChange }: { onChange?: (t: TextSize) => void } = {}) {
  const [size, setSize] = useState<TextSize>(readTextSize);
  const pick = (t: TextSize) => {
    setSize(t);
    setTextSize(t);
    onChange?.(t);
  };
  return (
    <div className="chips" role="radiogroup" aria-label="Text size">
      {TEXT_SIZES.map(([t, name]) => (
        <button key={t} role="radio" aria-checked={size === t} className={`chip ${size === t ? 'on' : ''}`} onClick={() => pick(t)}>{name}</button>
      ))}
    </div>
  );
}

/** Automatic (follows the iPhone's text size), Normal, Large, Larger or Largest. Saved on this device only. */
export function TextSizeCard() {
  const [size, setSize] = useState<TextSize>(readTextSize);
  return (
    <Fold id="text-size" title="Text size" summary={TEXT_SIZES.find(([t]) => t === size)?.[1]}>
      <p className="muted">Makes words and buttons bigger. Automatic follows the text size on your iPhone or iPad. This is saved on this device only.</p>
      <TextSizeChoices onChange={setSize} />
    </Fold>
  );
}
