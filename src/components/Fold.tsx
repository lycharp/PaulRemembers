import { useEffect, useState, type ReactNode } from 'react';

/**
 * Sections on Settings and Account fold down to one line (title, a short
 * summary and an arrow). They all start closed; which ones are open is
 * remembered on this device only, like Text size.
 */
const KEY = 'pr.openSections';
const EVENT = 'pr-open-section';

function readOpen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function saveOpen(id: string, open: boolean) {
  try {
    const all = new Set(readOpen());
    if (open) all.add(id);
    else all.delete(id);
    localStorage.setItem(KEY, JSON.stringify([...all]));
  } catch {
    /* storage blocked: it just starts closed next time */
  }
}

/** Opens a section (and remembers it), for when the app sends you there. */
export function openSection(id: string) {
  saveOpen(id, true);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
}

/** Whether a fold is open, remembered on this device. */
export function useFold(id: string, force = false) {
  const [open, setOpen] = useState(() => force || readOpen().includes(id));
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent<string>).detail === id && setOpen(true);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [id]);
  useEffect(() => {
    if (force) setOpen(true);
  }, [force]);
  const toggle = () => {
    saveOpen(id, !open);
    setOpen(!open);
  };
  return [open, toggle] as const;
}

/** A Settings or Account card that folds down to its title line. */
export function Fold({ id, title, summary, open: force, children }: {
  id: string;
  title: ReactNode;
  summary?: ReactNode;
  /** Keep it open (for example when something there needs attention). */
  open?: boolean;
  children: ReactNode;
}) {
  const [open, toggle] = useFold(id, force);
  return (
    <section className={`card pad fold ${open ? 'open' : ''}`} id={id}>
      <h3 className="fold-title">
        <button type="button" className="fold-head" aria-expanded={open} onClick={toggle}>
          <span className="fold-name">{title}</span>
          {summary && <span className="fold-sum">{summary}</span>}
          <span className="fold-chev" aria-hidden>›</span>
        </button>
      </h3>
      {open && <div className="fold-body">{children}</div>}
    </section>
  );
}
