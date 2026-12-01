import { act, render, screen } from '@testing-library/react';
import type { SyncActivity } from '../platform/types';
import { ActiveProgress, isTransfer } from './SyncProgress';

const at = (phase: SyncActivity['phase'], done = 0, started = Date.now()): SyncActivity => ({
  phase,
  done,
  started,
});

describe('the sync progress box', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts only changes going up or coming down as worth showing', () => {
    expect(isTransfer(at('Sending changes', 1))).toBe(true);
    expect(isTransfer(at('Downloading file'))).toBe(true);
    expect(isTransfer(at('Receiving changes', 0))).toBe(false);
    expect(isTransfer(at('Receiving changes', 2))).toBe(true);
    expect(isTransfer(at('Checking files', 1088))).toBe(false);
    expect(isTransfer(at('Syncing desktop files', 40))).toBe(false);
    expect(isTransfer(at('Finishing sync'))).toBe(false);
  });

  it('stays hidden through a routine check, however long', () => {
    render(<ActiveProgress activity={at('Checking files', 1088)} />);
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.queryByRole('complementary', { name: 'BenchWork sync' })).toBeNull();
  });

  it('shows a transfer that runs a while, and keeps showing it until the sync ends', () => {
    const { rerender } = render(<ActiveProgress activity={at('Sending changes', 3)} />);
    expect(screen.queryByRole('complementary', { name: 'BenchWork sync' })).toBeNull();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole('complementary', { name: 'BenchWork sync' })).toBeTruthy();
    rerender(<ActiveProgress activity={at('Finishing sync')} />);
    expect(screen.getByText('Finishing sync')).toBeTruthy();
  });
});
