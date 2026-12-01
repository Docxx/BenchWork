import { useEffect, useState } from 'react';
import { useApp } from './AppStoreContext';
import type { SyncActivity } from '../platform/types';
import './desktop-sync.css';

export function SyncProgress() {
  const activity = useApp((s) => s.relaySync.activity ?? s.desktopSync.activity);
  return activity && <ActiveProgress activity={activity} />;
}

/**
 * Whether this is a real transfer worth showing: changes going up or coming
 * down. Routine checks, which run every few seconds, stay out of sight.
 */
export function isTransfer(activity: SyncActivity): boolean {
  switch (activity.phase) {
    case 'Preparing files':
    case 'Sending changes':
    case 'Downloading file':
    case 'Updating local files':
      return true;
    case 'Receiving changes':
      return activity.done > 0;
    default:
      return false;
  }
}

/** A transfer shows once it has run this long, so quick ones never flash up. */
const SHOW_AFTER = 1500;

export function ActiveProgress({ activity }: { activity: SyncActivity }) {
  const [now, setNow] = useState(() => Date.now());
  // Once shown, the box stays until this sync finishes, through its checks.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => {
      clearInterval(timer);
    };
  }, []);
  const due = isTransfer(activity) && now - activity.started >= SHOW_AFTER;
  if (due && !shown) setShown(true);
  if (!shown && !due) return null;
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
