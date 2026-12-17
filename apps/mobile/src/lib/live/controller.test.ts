import { describe, expect, it, vi } from 'vitest';
import { createLiveController, type AppStateSource } from './controller';

/** A fake AppState: tests drive it with `emit`. */
function fakeAppState(initial: string) {
  const listeners = new Set<(s: string) => void>();
  const source: AppStateSource & { current: string } = {
    current: initial,
    listen(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  return {
    source,
    listeners,
    emit(state: string) {
      source.current = state;
      listeners.forEach((l) => l(state));
    },
  };
}

function setup(initial = 'active') {
  const app = fakeAppState(initial);
  const stops: ReturnType<typeof vi.fn>[] = [];
  const start = vi.fn(() => {
    const stop = vi.fn();
    stops.push(stop);
    return stop;
  });
  const onResume = vi.fn();
  const onChange = vi.fn();
  const detach = createLiveController({
    appState: app.source,
    start,
    onResume,
    onChange,
  }).attach();
  return { app, start, stops, onResume, onChange, detach };
}

describe('createLiveController', () => {
  it('connects at once when the app is already in the foreground', () => {
    const { start, onResume, onChange } = setup('active');
    expect(start).toHaveBeenCalledTimes(1);
    expect(onResume).not.toHaveBeenCalled(); // first connection: nothing was missed
    expect(onChange).toHaveBeenLastCalledWith(true);
  });

  it('does not connect while the app is in the background', () => {
    const { start } = setup('background');
    expect(start).not.toHaveBeenCalled();
  });

  it('disposes on background and reconnects + refetches when active again', () => {
    const { app, start, stops, onResume, onChange } = setup('active');
    app.emit('background');
    expect(stops[0]).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(false);
    app.emit('active');
    expect(start).toHaveBeenCalledTimes(2);
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(true);
  });

  it('starts on the first `active` after launching in the background, without a resume refetch', () => {
    const { app, start, onResume } = setup('background');
    app.emit('active');
    expect(start).toHaveBeenCalledTimes(1);
    expect(onResume).not.toHaveBeenCalled();
  });

  it('ignores `inactive` (iOS app switcher / notification shade) and repeated events', () => {
    const { app, start, stops, onChange } = setup('active');
    app.emit('inactive');
    app.emit('active');
    app.emit('active');
    expect(start).toHaveBeenCalledTimes(1);
    expect(stops[0]).not.toHaveBeenCalled();
    app.emit('background');
    app.emit('background');
    expect(stops[0]).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(2); // on, off
  });

  it('detach stops following AppState and disposes the subscriptions', () => {
    const { app, stops, detach, start } = setup('active');
    detach();
    expect(stops[0]).toHaveBeenCalledTimes(1);
    expect(app.listeners.size).toBe(0);
    app.emit('active');
    expect(start).toHaveBeenCalledTimes(1);
    detach(); // idempotent
    expect(stops[0]).toHaveBeenCalledTimes(1);
  });

  it('works without an onChange listener', () => {
    const app = fakeAppState('active');
    const detach = createLiveController({
      appState: app.source,
      start: () => () => {},
      onResume: () => {},
    }).attach();
    app.emit('background');
    expect(() => detach()).not.toThrow();
  });
});
