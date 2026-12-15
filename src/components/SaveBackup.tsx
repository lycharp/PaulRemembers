import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { doneSaving, startSaving } from '../autoBackup';
import { backupSize, PHONE_BACKUP_LIMIT, saveBackup, shareBackup, shareFirst, tooBigHere, type BuiltBackup, type Saved } from '../backup';
import type { Progress } from '../zipfile';

export const fileSize = (bytes?: number) => (bytes == null ? '' : bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

/** "650 MB" */
export const mb = (bytes = 0) => `${Math.round(bytes / 1e6)} MB`;

type Ready = { backup: BuiltBackup; name: string };

/**
 * Making and saving a backup by hand. On a computer it saves straight away.
 * On iPhone and iPad it makes the backup first and then waits for a second tap
 * ("Save backup"), because the Share sheet only opens straight after a tap.
 */
export function useBackupSaver(onSaved: (saved: NonNullable<Saved>, backup: BuiltBackup) => Promise<void>) {
  const [ready, setReady] = useState<Ready | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  /** The Download backup tap. */
  const start = async (make: (onProgress: Progress) => Promise<BuiltBackup>, name: string) => {
    setReady(null);
    const build = async () => {
      setProgress({ done: 0, total: 0 });
      try {
        return await make((done, total) => setProgress({ done, total }));
      } finally {
        setProgress(null);
      }
    };
    // Written down first, so if the app is closed partway the next open says so.
    startSaving('manual', name);
    try {
      if (shareFirst()) {
        setReady({ backup: await build(), name });
        return;
      }
      const { saved, backup } = await saveBackup(build, name);
      if (saved && backup) await onSaved(saved, backup);
    } finally {
      doneSaving();
    }
  };

  /** The Save backup tap: opens the Share sheet. Must run before any await in the tap. */
  const saveReady = async () => {
    if (!ready) return;
    startSaving('manual', ready.name);
    try {
      if (!(await shareBackup(ready.backup.blob, ready.name))) return; // closed the Share sheet: keep the button
    } finally {
      doneSaving();
    }
    setReady(null);
    await onSaved({ where: 'share', file: ready.name }, ready.backup);
  };

  return { ready, progress, start, saveReady };
}

/** "Making your backup… 40%" with a bar, while the backup is being made. */
export function BackupProgress({ progress }: { progress: { done: number; total: number } | null }) {
  if (!progress) return null;
  const pct = progress.total ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;
  return (
    <div className="sync-progress" style={{ marginTop: 12 }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className="sync-progress-bar"><div style={{ width: `${pct}%` }} /></div>
      <span className="muted small">
        Making your backup… {pct}%{progress.total ? ` (${fileSize(progress.done)} of ${fileSize(progress.total)})` : ''}. Keep this screen open until it’s ready.
      </span>
    </div>
  );
}

/** iPhone and iPad: the backup is made, now tap Save backup. */
export function ReadyToSave({ ready, busy, onSave }: { ready: Ready | null; busy: boolean; onSave: () => void }) {
  if (!ready) return null;
  return (
    <div className="notice ok small">
      <span>
        <strong>Your backup is ready</strong> ({fileSize(ready.backup.blob.size)}). Tap <strong>Save backup</strong>, then choose{' '}
        <strong>Save to Files</strong>, pick a folder such as <strong>iCloud Drive</strong>, and tap <strong>Save</strong>.
      </span>
      <div className="row">
        <button className="btn primary" disabled={busy} onClick={onSave}>Save backup</button>
      </div>
    </div>
  );
}

/**
 * How big a backup of everything (or of the given journals) would be, and
 * whether it is too big to offer on this device (iPhone and iPad only).
 */
export function useBackupTooBig(journalIds?: string[]) {
  const key = journalIds?.join() ?? '';
  const bytes = useLiveQuery(() => backupSize(journalIds), [key]);
  return { bytes, tooBig: bytes != null && tooBigHere(bytes) };
}

/** "Your backup is too big to save on this iPhone…" */
export function TooBigNotice({ bytes }: { bytes?: number }) {
  const device = /iPhone|iPod/.test(navigator.userAgent) ? 'iPhone' : 'iPad';
  return (
    <div className="notice warn small">
      <span>
        <strong>This backup is too big to save on this {device}</strong> (about {mb(bytes)}; the limit is {mb(PHONE_BACKUP_LIMIT)}).
        Make a backup in a browser on a PC or Mac instead.
      </span>
    </div>
  );
}
