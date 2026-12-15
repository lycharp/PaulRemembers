import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { allowFolder, checkUnfinished, getDaily, nextSlot, runDailyIfDue, saveDailyByDownload, saveDailyToFolder, UNFINISHED, type Waiting } from '../autoBackup';
import { useCloud } from '../cloud/cloud';
import { db, getSetting } from '../db';
import { shareFirst } from '../backup';
import { go } from '../util';
import { openSection } from './Fold';
import { isIPhoneOrIPad } from './IosSaveTip';

/**
 * Runs the daily backup when it is due: when the app opens, when it comes back
 * to the front, and at the chosen time while it is open. Shows a bar only when
 * the person has to tap something. Otherwise it may say that the last backup
 * didn't finish (iPhone closed the app while saving it).
 */
export function DailyBackupBar() {
  const cloud = useCloud();
  const [waiting, setWaiting] = useState<Waiting>({ kind: 'none' });
  const [later, setLater] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState('');
  const cfg = useLiveQuery(() => getDaily(), []);
  const last = useLiveQuery(() => getSetting<number>('lastDailyBackup'), []);
  const waitingRef = useRef(waiting);
  waitingRef.current = waiting;

  useEffect(() => {
    // Wait for sign-in to settle, so a signed-in backup includes everything.
    if (!cloud.ready || cloud.syncing || !cfg?.on) return;
    let stop = false;
    const check = async () => {
      if (stop || document.visibilityState !== 'visible' || waitingRef.current.kind !== 'none') return;
      const w = await runDailyIfDue();
      if (!stop) setWaiting(w);
    };
    void check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    // While the app is open, also run at the chosen time.
    const timer = setTimeout(check, Math.min(nextSlot(cfg.time) - Date.now() + 1000, 2 ** 31 - 1));
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [cloud.ready, cloud.syncing, cfg?.on, cfg?.time, cfg?.since, last]);

  if (saved && isIPhoneOrIPad())
    return (
      <div className="update-bar" role="status">
        <span className="wrap">Tap <strong>More…</strong> → <strong>Save to Files</strong> → <strong>iCloud Drive</strong>.</span>
        <button className="link" onClick={() => setSaved(false)}>OK</button>
      </div>
    );
  // Nothing to save right now: maybe suggest a backup (once a week).
  if (waiting.kind === 'none' || later || !cfg?.on) return <UnfinishedBar />;

  const save = async () => {
    setBusy(true);
    setErr('');
    let done = true;
    try {
      if (waiting.kind === 'save') {
        // On iPhone and iPad this opens the Share sheet; closing it keeps the bar.
        done = await saveDailyByDownload(waiting).catch((e) => {
          setErr(e instanceof Error ? e.message : String(e));
          return false;
        });
        if (done && !shareFirst()) setSaved(true);
      } else if (waiting.kind === 'allow') {
        if (await allowFolder()) await saveDailyToFolder();
      }
    } finally {
      if (done) setWaiting({ kind: 'none' });
      setBusy(false);
    }
  };

  return (
    <div className="update-bar" role="status">
      <span className="wrap">
        {err ? <>Your daily backup couldn’t be saved ({err}). Tap <strong>Save</strong> to try again.</> : waiting.kind === 'allow' ? <>Time for your daily backup. Allow saving to “{waiting.folder}”.</> : shareFirst() ? <>Your daily backup is ready. Tap <strong>Save</strong>, then <strong>Save to Files</strong>.</> : <>Your daily backup is ready.</>}
      </span>
      <button className="btn primary" onClick={save} disabled={busy}>{waiting.kind === 'allow' ? 'Allow and save' : 'Save'}</button>
      <button className="link" onClick={() => setLater(true)}>Later</button>
    </div>
  );
}

/**
 * "Your last backup didn't finish": iPhone closed the app while a backup was
 * being made or saved, so nothing could say so at the time.
 */
function UnfinishedBar() {
  useEffect(() => void checkUnfinished(), []);
  const at = useLiveQuery(() => getSetting<number>(UNFINISHED), []);
  if (!at) return null;
  const close = () => db.settings.delete(UNFINISHED);
  const again = () => {
    void close();
    openSection('backup');
    go('/settings');
    setTimeout(() => document.getElementById('backup')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  };
  return (
    <div className="update-bar" role="status">
      <span className="wrap">Your last backup didn’t finish. {isIPhoneOrIPad() ? 'Try again, or make one on a PC or Mac.' : 'Please try again.'}</span>
      <button className="btn primary" onClick={again}>Try again</button>
      <button className="link" onClick={close}>OK</button>
    </div>
  );
}
