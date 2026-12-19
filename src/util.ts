import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { checkFile, getBlob } from './mediaStore';

/** Tiny hash router: #/, #/entry/<id>, #/new, #/calendar, #/insights, #/import, #/settings */
const readHash = () => window.location.hash.replace(/^#/, '') || '/';
let route = readHash();
const listeners = new Set<() => void>();

/**
 * A page with unsaved work can hold navigation: it gets the route the person
 * tried to open and decides (e.g. after asking) whether to go there with go().
 */
let leaveGuard: ((to: string) => void) | null = null;
export const setLeaveGuard = (fn: ((to: string) => void) | null) => {
  leaveGuard = fn;
};

window.addEventListener('hashchange', () => {
  const next = readHash();
  if (next === route) return;
  if (leaveGuard) {
    // Put the address back (without another hashchange) and let the page ask.
    history.replaceState(null, '', `#${route}`);
    leaveGuard(next);
    return;
  }
  route = next;
  listeners.forEach((l) => l());
});
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
export const useRoute = () => useSyncExternalStore(subscribe, () => route);
export const go = (path: string) => {
  window.location.hash = path;
};

/**
 * Object URL for a stored photo, video or recording, revoked when the
 * component unmounts. null: this device doesn't have the file. The file is
 * checked against its fingerprint once per session; a wrong one is replaced
 * with the account's copy, and the new one shows when it arrives.
 */
export function useMediaUrl(id: string | undefined) {
  const media = useLiveQuery(async () => (id ? (await db.media.get(id)) ?? null : null), [id]);
  const [url, setUrl] = useState<string | null>();
  useEffect(() => {
    if (media === undefined) return;
    let u: string | undefined;
    let live = true;
    getBlob(media ?? undefined).then((blob) => {
      if (!live) return;
      if (!blob) return setUrl(null);
      setUrl((u = URL.createObjectURL(blob)));
      // Videos are checked in the background batches instead (reading a whole video here would use a lot of memory).
      if (media && media.kind !== 'video') void checkFile(media);
    });
    return () => {
      live = false;
      // A little later, so the old picture stays up until the new one is ready.
      if (u) setTimeout(() => URL.revokeObjectURL(u!), 2000);
    };
  }, [media]);
  return url;
}

export const fmtDay = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
export const fmtShort = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
export const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
export const monthKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
export const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const fmtMonth = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};
export const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** <input type="datetime-local"> wants local time without a zone. */
export const toLocalInput = (ms: number) => {
  const d = new Date(ms);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const MOODS = [
  { id: 'very-pleasant', emoji: '😄', label: 'Very pleasant' },
  { id: 'pleasant', emoji: '🙂', label: 'Pleasant' },
  { id: 'neutral', emoji: '😐', label: 'Neutral' },
  { id: 'unpleasant', emoji: '🙁', label: 'Unpleasant' },
  { id: 'very-unpleasant', emoji: '😢', label: 'Very unpleasant' },
];
export const moodFor = (id?: string) => MOODS.find((m) => m.id === id);

export const PROMPTS = [
  'What made you smile today?',
  'Describe a moment from today you want to remember.',
  'Who are you grateful for right now, and why?',
  'What is something you are looking forward to?',
  'Write about a place that feels like home.',
  'What did you learn about yourself this week?',
  'Describe a favorite memory with someone you love.',
  'What is a small thing that brought you comfort lately?',
  'What would you tell yourself a year ago?',
  'What does a perfect ordinary day look like for you?',
  'Write about a photo you took recently and why you took it.',
  'What has been on your mind the most today?',
  'What is something you want to let go of?',
  'Describe the sounds and smells around you right now.',
  'What tradition means the most to you?',
];
