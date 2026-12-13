import { useEffect, useState, type ReactNode } from 'react';
import { getSetting } from '../db';
import { go } from '../util';
import { Dialog } from './Sharing';
import { openSection } from './Fold';
import { TextSizeChoices, ThemeChoices } from './Settings';
import { useTourOpen } from './Tour';

/**
 * The "What's new" pop-up. To announce something new later: give it a new id
 * (so everyone sees it again, including people who chose "Don't show this
 * again" for the old one) and change the words below.
 */
const NEWS: { id: string; title: string; body: ReactNode; button?: { label: string; href: string; opens?: string } } = {
  id: 'appearance-2026-12',
  title: 'New: make it look your way ✨',
  body: (
    <>
      <p>You can now change how Paul Remembers looks on this device.</p>
      <p className="news-label"><strong>Light or Dark</strong></p>
      <ThemeChoices />
      <p className="news-label"><strong>Text size</strong> (bigger words and buttons)</p>
      <TextSizeChoices />
      <p className="muted">You can change these any time on the Account page, under Appearance.</p>
    </>
  ),
  button: { label: 'Open Account Settings', href: '/account', opens: 'appearance' },
};

const hiddenKey = `pr.newsHidden.${NEWS.id}`;
const isHidden = () => {
  try {
    return localStorage.getItem(hiddenKey) === '1';
  } catch {
    return false;
  }
};

/** Shown at most once each time the app is opened. */
let shownThisOpen = false;
/** Whether the tour had already been seen when the app opened (checked once). */
let tourSeenAtOpen: Promise<boolean> | undefined;
const tourWasSeen = () => (tourSeenAtOpen ??= getSetting<boolean>('tourSeen').then((v) => !!v, () => false));

/**
 * Shows the news once each time the app opens, until "Don't show this again"
 * is selected (remembered on this device only). Waits until the journal has
 * loaded, and never shows on top of the tour or another pop-up. Someone who
 * hasn't had the tour yet gets the tour first and this the next time.
 */
export function WhatsNew({ ready }: { ready: boolean }) {
  const tourOpen = useTourOpen();
  const [open, setOpen] = useState(false);
  const [never, setNever] = useState(false);

  useEffect(() => void tourWasSeen(), []);

  useEffect(() => {
    if (!ready || tourOpen || shownThisOpen || isHidden()) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled || shownThisOpen) return;
      if (!(await tourWasSeen())) return; // tour first, this next time
      if (cancelled || document.querySelector('.dialog-backdrop, .tour')) return;
      shownThisOpen = true;
      setOpen(true);
    }, 1200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ready, tourOpen]);

  if (!open) return null;
  const close = () => {
    if (never) {
      try {
        localStorage.setItem(hiddenKey, '1');
      } catch {
        /* storage blocked: it just shows again next time */
      }
    }
    setOpen(false);
  };
  return (
    <Dialog title={NEWS.title} onClose={close}>
      <div className="whats-new">{NEWS.body}</div>
      <label className="news-never">
        <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} /> Don't show this again
      </label>
      <div className="row">
        <button type="button" className="btn primary" onClick={close}>Done</button>
        {NEWS.button && (
          <button type="button" className="btn" onClick={() => { close(); if (NEWS.button!.opens) openSection(NEWS.button!.opens); go(NEWS.button!.href); }}>{NEWS.button.label}</button>
        )}
      </div>
    </Dialog>
  );
}
