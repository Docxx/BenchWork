import { useEffect, useState } from 'react';
import { useApp } from './AppStoreContext';
import type { SyncActivity } from '../platform/types';
import './desktop-sync.css';

export function SyncProgress() {
  const activity = useApp((s) => s.relaySync.activity ?? s.desktopSync.activity);
  return activity && <ActiveProgress activity={activity} />;
}

function ActiveProgress({ activity }: { activity: SyncActivity }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // Routine short background checks should not flash over the notebook.
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1100);
    return () => {
      clearInterval(timer);
    };
  }, []);
  if (now === null) return null;
  const { phase, done, total, path, started } = activity;
  const elapsed = (now - started) / 1000;
  const remaining =
    total && done >= 3 && done < total && elapsed >= 3 && phase === 'Sending changes'
      ? Math.ceil(((total - done) * elapsed) / done)
      : null;
  const unit =
    phase === 'Sending changes' || phase === 'Downloading file' || phase === 'Receiving changes'
      ? 'pieces'
      : 'files';
  return (
    <aside className="sync-progress-box" aria-label="BenchWork sync">
      <strong>BenchWork sync</strong>
      <span>{phase}</span>
      <progress aria-label={phase} {...(total ? { value: done, max: total } : {})} />
      {total || done > 0 ? (
        <small>
          {done}
          {total ? ' of ' + String(total) : ''} {unit}
        </small>
      ) : null}
      {path && (
        <small className="sync-progress-path" title={path}>
          {path}
        </small>
      )}
      {remaining !== null && (
        <small>
          About{' '}
          {remaining < 60 ? String(remaining) + ' sec' : String(Math.ceil(remaining / 60)) + ' min'}{' '}
          left in this upload batch
        </small>
      )}
    </aside>
  );
}
