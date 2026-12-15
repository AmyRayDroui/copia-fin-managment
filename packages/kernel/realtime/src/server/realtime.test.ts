import type { MessagingService } from '@hl/messaging/server';
import { describe, expect, it, vi } from 'vitest';
import {
  graphqlWsOptions,
  RealtimeModule,
  RealtimeService,
  type TenantEvent,
} from './index.js';

/** Fake MessagingService whose broker side is the returned `emit`. */
function setup() {
  let onEvent: (e: TenantEvent, key: string) => void = () => {};
  const messaging = {
    subscribe: vi.fn(
      async (_bindings: string[], h: typeof onEvent) => void (onEvent = h),
    ),
  };
  const svc = new RealtimeService(messaging as unknown as MessagingService);
  return {
    svc,
    messaging,
    emit: (e: TenantEvent, key: string) => onEvent(e, key),
  };
}

const collect = <T>(it: AsyncIterableIterator<T>) => {
  const got: T[] = [];
  const done = (async () => {
    for await (const e of it) got.push(e);
  })();
  return { got, done };
};
const tick = () => new Promise((r) => setTimeout(r, 10));

describe('RealtimeService', () => {
  it('starts one broker subscription on the first subscriber only', async () => {
    const { svc, messaging } = setup();
    await svc.subscribe({ householdId: 'A' }, 'k');
    await svc.subscribe({ householdId: 'B' }, ['k', 'j']);
    expect(messaging.subscribe).toHaveBeenCalledTimes(1);
    expect(messaging.subscribe).toHaveBeenCalledWith(
      ['#'],
      expect.any(Function),
    );
  });

  it('retries the broker subscription after a failure', async () => {
    const { svc, messaging } = setup();
    messaging.subscribe.mockRejectedValueOnce(new Error('down'));
    await expect(svc.subscribe({ householdId: 'A' }, 'k')).rejects.toThrow(
      'down',
    );
    await svc.subscribe({ householdId: 'A' }, 'k');
    expect(messaging.subscribe).toHaveBeenCalledTimes(2);
  });

  it('delivers only the caller tenant events', async () => {
    const { svc, emit } = setup();
    const a = collect(
      await svc.subscribe<TenantEvent>({ householdId: 'A' }, 'x.changed'),
    );
    const b = collect(
      await svc.subscribe<TenantEvent>({ householdId: 'B' }, 'x.changed'),
    );
    emit({ householdId: 'A' }, 'x.changed');
    emit({ householdId: 'B' }, 'x.changed');
    emit({ householdId: 'A' }, 'x.changed');
    await tick();
    expect(a.got).toEqual([
      { householdId: 'A', event: 'x.changed' },
      { householdId: 'A', event: 'x.changed' },
    ]);
    expect(b.got).toEqual([{ householdId: 'B', event: 'x.changed' }]);
  });

  it('only delivers the subscribed routing key', async () => {
    const { svc, emit } = setup();
    const a = collect(
      await svc.subscribe<TenantEvent>({ householdId: 'A' }, 'x.changed'),
    );
    emit({ householdId: 'A' }, 'y.changed');
    await tick();
    expect(a.got).toEqual([]);
  });

  it('drops events with a missing, empty or look-alike householdId', async () => {
    const { svc, emit } = setup();
    const a = collect(
      await svc.subscribe<TenantEvent>({ householdId: 'A' }, 'k'),
    );
    for (const bad of [
      {},
      { householdId: '' },
      { householdId: 'a' },
      { householdId: 'A ' },
      null,
    ]) {
      emit(bad as never, 'k');
    }
    await tick();
    expect(a.got).toEqual([]);
  });

  it('stops delivering after the iterator is returned', async () => {
    const { svc, emit } = setup();
    const it = await svc.subscribe<TenantEvent>({ householdId: 'A' }, 'k');
    const a = collect(it);
    await it.return?.();
    emit({ householdId: 'A' }, 'k');
    await tick();
    expect(a.got).toEqual([]);
  });
});

describe('graphqlWsOptions', () => {
  const context = (opts: ReturnType<typeof graphqlWsOptions>, extra: object) =>
    (opts.context as (c: unknown) => unknown)({ extra });

  it('stores the authenticated tenant for the context', async () => {
    const authenticate = vi.fn(async (p?: Record<string, unknown>) => ({
      householdId: String(p?.token),
    }));
    const opts = graphqlWsOptions(authenticate);
    const extra = {};
    await opts.onConnect!({
      connectionParams: { token: 'h1' },
      extra,
    } as never);
    expect(authenticate).toHaveBeenCalledWith({ token: 'h1' });
    expect(context(opts, extra)).toEqual({ tenant: { householdId: 'h1' } });
  });

  it('passes undefined connectionParams through to authenticate', async () => {
    const authenticate = vi.fn(async () => ({ householdId: 'h' }));
    await graphqlWsOptions(authenticate).onConnect!({ extra: {} } as never);
    expect(authenticate).toHaveBeenCalledWith(undefined);
  });

  it('propagates an auth failure and leaves no tenant behind', async () => {
    const opts = graphqlWsOptions(async () => {
      throw new Error('Forbidden');
    });
    const extra = {};
    await expect(
      opts.onConnect!({ connectionParams: {}, extra } as never),
    ).rejects.toThrow('Forbidden');
    expect(context(opts, extra)).toEqual({ tenant: undefined });
  });

  it('keeps tenants of different connections separate', async () => {
    const opts = graphqlWsOptions(async (p) => ({ householdId: String(p?.t) }));
    const e1 = {};
    const e2 = {};
    await opts.onConnect!({ connectionParams: { t: 'A' }, extra: e1 } as never);
    await opts.onConnect!({ connectionParams: { t: 'B' }, extra: e2 } as never);
    expect(context(opts, e1)).toEqual({ tenant: { householdId: 'A' } });
    expect(context(opts, e2)).toEqual({ tenant: { householdId: 'B' } });
  });
});

describe('RealtimeModule', () => {
  it('is a decorated class', () => {
    expect(RealtimeModule).toBeTypeOf('function');
  });
});
