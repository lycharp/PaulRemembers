import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './components/Icon';
import { rememberJournalOnline } from './cloud/cloud';
import { db, getSetting, isOwnJournal, isSystemJournal, isWritableJournal, listJournals, setSetting, type Entry, type Journal } from './db';
import { nameOf, usePeople, type Person } from './cloud/people';
import { FitLine, PersonIcon } from './components/People';

/** 'all' shows every journal; otherwise a journal id. Remembered on this device. */
export type JournalChoice = 'all' | string;

export const useJournals = (): Journal[] | undefined => useLiveQuery(listJournals, []);
/** Journals you can add entries to (not ones shared with you read-only). */
export const useWritableJournals = (): Journal[] | undefined =>
  useLiveQuery(async () => (await listJournals()).filter(isWritableJournal), []);

/**
 * Can you add an entry where you are looking? Not in a journal shared with you
 * read-only. With "All" showing, yes if any journal is yours to write in (or you
 * have none yet: one is made for you). Hides the + / New entry while read-only.
 */
export function useCanWriteHere(): boolean {
  const [current] = useCurrentJournal();
  const journals = useJournals();
  if (!journals) return false;
  if (current !== 'all') {
    const j = journals.find((x) => x.id === current);
    return !j || isWritableJournal(j);
  }
  return journals.length === 0 || journals.some(isWritableJournal);
}

/**
 * Where to start when no journal has been picked yet on this device (or saved
 * with the account): usually All journals. But someone invited to a shared
 * journal who hasn't written anything of their own starts on their own (empty)
 * journal, so its page lists the journals shared with them, each with Open.
 */
async function firstJournal(): Promise<JournalChoice> {
  const journals = await listJournals();
  const own = journals.filter((j) => isOwnJournal(j) && !isSystemJournal(j));
  if (!own.length || !journals.some((j) => !isOwnJournal(j))) return 'all';
  const ownIds = new Set(journals.filter(isOwnJournal).map((j) => j.id));
  const wroteAny = (await db.entries.where('journalId').anyOf([...ownIds]).count()) > 0;
  return wroteAny ? 'all' : own[0].id;
}

/** The chosen journal; `loaded` is false until it has been read from storage. */
export function useCurrentJournal(): [JournalChoice, (c: JournalChoice) => void, boolean] {
  const stored = useLiveQuery(async () => {
    const c = (await getSetting<string>('currentJournal')) ?? (await firstJournal());
    // Fall back to all journals if the remembered one was deleted.
    return c === 'all' || (await db.journals.get(c)) ? c : 'all';
  }, []);
  const choose = (c: JournalChoice) => {
    void setSetting('currentJournal', c);
    rememberJournalOnline(c);
  };
  return [stored ?? 'all', choose, stored !== undefined];
}

/**
 * Bookmarks on entries in journals shared with you read-only. They are kept
 * on this device only, so the owner's journal is never changed.
 */
const SHARED_BOOKMARKS = 'sharedBookmarks';
export async function toggleSharedBookmark(entryId: string) {
  const ids = new Set((await getSetting<string[]>(SHARED_BOOKMARKS)) ?? []);
  if (ids.has(entryId)) ids.delete(entryId); else ids.add(entryId);
  await setSetting(SHARED_BOOKMARKS, [...ids]);
}

/** Tells whether an entry is bookmarked: your own bookmark for read-only journals, the entry's flag otherwise. */
export function useIsBookmarked(): (e: Entry) => boolean {
  const data = useLiveQuery(async () => ({
    shared: new Set((await getSetting<string[]>(SHARED_BOOKMARKS)) ?? []),
    viewer: new Set((await listJournals()).filter((j) => j.role === 'viewer').map((j) => j.id)),
  }), []);
  return (e: Entry) => (data?.viewer.has(e.journalId) ? data.shared.has(e.id) : !!e.bookmarked);
}

/** Entries in the chosen journal (or all), newest first. */
export function useEntries(): Entry[] | undefined {
  const [current] = useCurrentJournal();
  return useLiveQuery(async () => {
    const all = await db.entries.orderBy('date').reverse().toArray();
    return current === 'all' ? all : all.filter((e) => e.journalId === current);
  }, [current]);
}

export function JournalDot({ color }: { color?: string }) {
  return <span className="journal-dot" style={{ background: color ?? 'var(--accent)' }} aria-hidden />;
}

/** Whose journal it is, for journals shared with you (undefined for your own). */
function ownerOf(j: Journal | undefined, byId: Map<string, Person>): Person | undefined {
  if (!j || isOwnJournal(j)) return undefined;
  return (j.ownerId && byId.get(j.ownerId)) || { id: j.ownerId ?? j.id, email: j.ownerEmail };
}

/**
 * A journal's name as everyone sees it: your own journals by name, journals
 * shared with you with the owner's name in front ("Paul P · My Journal"),
 * so two journals called "My Journal" can be told apart.
 */
export function useJournalLabel(): (j?: Journal) => string {
  const { byId } = usePeople();
  return (j) => {
    if (!j) return '';
    const owner = ownerOf(j, byId);
    return owner ? `${nameOf(owner)} · ${j.name}` : j.name;
  };
}

/** The journal's coloured dot, or the owner's icon for a journal shared with you. */
export function JournalMark({ journal }: { journal?: Journal }) {
  const { byId } = usePeople();
  const owner = ownerOf(journal, byId);
  return owner ? <PersonIcon id={owner.id} person={owner} /> : <JournalDot color={journal?.color} />;
}

/** Your own journals first, then the ones shared with you, then System journals ("Orphaned Entries", only once it exists). */
export function splitJournals<J extends Journal>(journals: J[]): { mine: J[]; shared: J[]; system: J[] } {
  return {
    mine: journals.filter((j) => isOwnJournal(j) && !isSystemJournal(j)),
    shared: journals.filter((j) => !isOwnJournal(j)),
    system: journals.filter(isSystemJournal),
  };
}

/** The little "shared" sign after a journal's name: shared with you, or one of yours you've shared. */
export function SharedSign({ journal }: { journal?: Journal }) {
  const { sharedByMe } = usePeople();
  if (!journal) return null;
  const mine = isOwnJournal(journal);
  if (mine && !sharedByMe(journal)) return null;
  const title = mine ? "You've shared this" : 'Shared with you';
  return <span className="shared-sign" title={title} aria-label={title} role="img"><Icon name="shared" /></span>;
}

/**
 * One line under an entry's buttons: which journal it's in, and if it's one
 * of yours that you've shared, who with (see FitLine for how it fits).
 */
export function JournalLine({ journal }: { journal?: Journal }) {
  const label = useJournalLabel();
  const { sharedWith } = usePeople();
  if (!journal) return null;
  return (
    <FitLine className="journal-line" people={sharedWith(journal)}
      lead={<><JournalMark journal={journal} /><span className="fit-shrink">{label(journal)}</span><SharedSign journal={journal} /></>} />
  );
}

/** "Shared with 🦄 Laup · 🐻 Robert", under the name of a journal of yours that you've shared. */
export function SharedWithLine({ journal }: { journal?: Journal }) {
  const { sharedWith } = usePeople();
  const people = sharedWith(journal);
  if (!people.length) return null;
  return <FitLine className="muted small shared-with" people={people} lead={<span>Shared with</span>} />;
}

/** Mark, full name and shared sign together: "🐻 Sam · My Journal 👥". */
export function JournalName({ journal }: { journal?: Journal }) {
  const label = useJournalLabel();
  if (!journal) return null;
  return <span className="journal-name"><JournalMark journal={journal} /> <span>{label(journal)}</span> <SharedSign journal={journal} /></span>;
}

/** "Shared by Sam · you can read", for the top of a shared journal's page. */
export function useSharedLine(): (j?: Journal) => string {
  const { byId } = usePeople();
  return (j) => {
    const owner = ownerOf(j, byId);
    if (!j || !owner) return '';
    return `Shared by ${nameOf(owner)} · you can ${j.role === 'editor' ? 'edit' : 'read'}`;
  };
}

/** Phones and narrow windows: the journal list slides up from the bottom. Wider: a small menu under the name. */
const isNarrow = () => window.matchMedia('(max-width: 760px)').matches;

/**
 * Switching journals. Two looks:
 * - 'title': the journal's name at the top of a page is itself the button,
 *   with a small round arrow after it (Journal and Calendar pages).
 * - 'button': a button showing the chosen journal (Insights, which has no journal title).
 * On a phone it opens a list from the bottom of the screen; on a computer, a
 * small menu just under the name. Both show All journals, then yours, then
 * shared ones, each with its full name and icons.
 * With only one journal there is nothing to switch to: 'title' shows the plain
 * name (children) and 'button' shows nothing.
 */
export function JournalSelect({ className = '', variant = 'button', children }: { className?: string; variant?: 'button' | 'title'; children?: ReactNode }) {
  const journals = useJournals();
  const [current, setCurrent] = useCurrentJournal();
  const [open, setOpen] = useState<null | 'sheet' | { top: number; left: number; maxHeight: number }>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', k);
    // The menu under the name is placed once; close it if the window changes size.
    const r = () => open !== 'sheet' && setOpen(null);
    window.addEventListener('resize', r);
    return () => {
      window.removeEventListener('keydown', k);
      window.removeEventListener('resize', r);
    };
  }, [open]);
  // While the list is open, freeze the page behind it. Otherwise iPhone Safari
  // sends a swipe on the list through to the journal page underneath.
  useEffect(() => {
    if (!open) return;
    const html = document.documentElement.style;
    const prev = html.overflow;
    html.overflow = 'hidden';
    const stop = (e: TouchEvent) => {
      // Let the list scroll itself when it is taller than the screen; block every other swipe.
      const sheet = (e.target as Element | null)?.closest?.('.sheet');
      if (!sheet || sheet.scrollHeight <= sheet.clientHeight) e.preventDefault();
    };
    document.addEventListener('touchmove', stop, { passive: false });
    return () => {
      html.overflow = prev;
      document.removeEventListener('touchmove', stop);
    };
  }, [open]);
  if (!journals || journals.length < 2) return variant === 'title' ? <>{children}</> : null;
  const { mine, shared, system } = splitJournals(journals);
  const pick = (c: string) => {
    setCurrent(c);
    setOpen(null);
  };
  const show = () => {
    const b = btnRef.current?.getBoundingClientRect();
    if (isNarrow() || !b) return setOpen('sheet');
    // Below the whole heading, so the "Shared with" line under the name stays visible.
    const head = btnRef.current?.closest('.page-head .grow')?.getBoundingClientRect() ?? b;
    const top = head.bottom + 8;
    setOpen({ top, left: Math.max(8, Math.min(b.left, window.innerWidth - 328)), maxHeight: Math.max(200, window.innerHeight - top - 16) });
  };
  const row = (j: Journal) => (
    <button key={j.id} className={current === j.id ? 'on' : ''} onClick={() => pick(j.id)}><JournalName journal={j} /></button>
  );
  const menu = open !== 'sheet' && open;
  return (
    <>
      {variant === 'title' ? (
        <button ref={btnRef} className={`name-switch ${className}`} data-tour="journal-name" onClick={show} aria-haspopup="dialog" aria-label="Switch journal">
          {children}
          <span className="name-switch-arrow" aria-hidden><Icon name="chevron-down" /></span>
        </button>
      ) : (
        <button ref={btnRef} className={`btn journal-btn ${className}`} onClick={show} aria-haspopup="dialog">
          {/* Pages without a journal title (Insights) show which journal is chosen. */}
          {className.includes('page-select')
            ? (current === 'all' ? <span className="journal-name"><span className="journal-dot all" aria-hidden /> All journals</span> : <JournalName journal={journals.find((j) => j.id === current)} />)
            : 'Journals'} <span aria-hidden>▾</span>
        </button>
      )}
      {open && createPortal(
        <div className={`sheet-backdrop ${menu ? 'menu-backdrop' : ''}`} onClick={() => setOpen(null)}>
          <div className={`sheet ${menu ? 'journal-menu' : ''}`} role="dialog" aria-label="Journals" onClick={(e) => e.stopPropagation()}
            style={menu ? { top: menu.top, left: menu.left, maxHeight: menu.maxHeight } : undefined}>
            {!menu && <div className="sheet-grip" aria-hidden />}
            <button className={current === 'all' ? 'on' : ''} onClick={() => pick('all')}><span className="journal-name"><span className="journal-dot all" aria-hidden /> All journals</span></button>
            {mine.length > 0 && <div className="journal-list-head">My journals</div>}
            {mine.map(row)}
            {shared.length > 0 && <div className="journal-list-head">Shared with me</div>}
            {shared.map(row)}
            {system.length > 0 && <div className="journal-list-head">System journals</div>}
            {system.map(row)}
            {!menu && <button className="btn sheet-close" onClick={() => setOpen(null)}>Close</button>}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
