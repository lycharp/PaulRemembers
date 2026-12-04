import { useState } from 'react';
import { saveBackup, shareBackup, shareFirst, type BuiltBackup, type Saved } from '../backup';

export const fileSize = (bytes?: number) => (bytes == null ? '' : bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

type Ready = { backup: BuiltBackup; name: string };

/**
 * Making and saving a backup by hand. On a computer it saves straight away.
 * On iPhone and iPad it makes the backup first and then waits for a second tap
 * ("Save backup"), because the Share sheet only opens straight after a tap.
 */
export function useBackupSaver(onSaved: (saved: NonNullable<Saved>, backup: BuiltBackup) => Promise<void>) {
  const [ready, setReady] = useState<Ready | null>(null);

  /** The Download backup tap. */
  const start = async (make: () => Promise<BuiltBackup>, name: string) => {
    setReady(null);
    if (shareFirst()) {
      setReady({ backup: await make(), name });
      return;
    }
    const { saved, backup } = await saveBackup(make, name);
    if (saved && backup) await onSaved(saved, backup);
  };

  /** The Save backup tap: opens the Share sheet. Must run before any await in the tap. */
  const saveReady = async () => {
    if (!ready) return;
    if (!(await shareBackup(ready.backup.blob, ready.name))) return; // closed the Share sheet: keep the button
    setReady(null);
    await onSaved({ where: 'share', file: ready.name }, ready.backup);
  };

  return { ready, start, saveReady };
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
