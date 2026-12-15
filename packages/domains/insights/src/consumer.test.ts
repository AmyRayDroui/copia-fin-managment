import 'reflect-metadata';
import type { MessagingService } from '@hl/messaging/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InsightsConsumer } from './server/insights.consumer.js';

type Handler = (p: unknown) => Promise<void>;

function setup(consume = vi.fn().mockResolvedValue(undefined)) {
  const messaging = { consume, publish: vi.fn().mockResolvedValue(undefined) };
  const consumer = new InsightsConsumer(
    messaging as unknown as MessagingService,
  );
  return { messaging, consumer };
}
const handlerOf = (consume: ReturnType<typeof vi.fn>) =>
  consume.mock.calls[0]![1] as Handler;

describe('InsightsConsumer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('consumes ledger.transactions.changed and emits insights.summary.changed', async () => {
    const { messaging, consumer } = setup();
    consumer.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(messaging.consume.mock.calls[0]![0]).toMatchObject({
      name: 'insights.summary',
      bindings: ['ledger.transactions.changed'],
    });
    await handlerOf(messaging.consume)({ householdId: 'hh-a', count: 5 });
    expect(messaging.publish).toHaveBeenCalledWith('insights.summary.changed', {
      householdId: 'hh-a',
    });
  });

  it('rejects malformed messages (retry, then DLQ)', async () => {
    const { messaging, consumer } = setup();
    consumer.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    await expect(handlerOf(messaging.consume)({ count: 1 })).rejects.toThrow(
      'Malformed',
    );
    await expect(handlerOf(messaging.consume)(null)).rejects.toThrow(
      'Malformed',
    );
    expect(messaging.publish).not.toHaveBeenCalled();
  });

  it('retries starting while the broker is down, and stops on destroy', async () => {
    const consume = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(undefined);
    const { consumer } = setup(consume);
    consumer.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(consume).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(consume).toHaveBeenCalledTimes(2);

    const down = setup(vi.fn().mockRejectedValue(new Error('down')));
    down.consumer.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    down.consumer.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(down.messaging.consume).toHaveBeenCalledTimes(1);
  });

  it('does not reschedule when stopped during a failing start', async () => {
    let fail!: (e: Error) => void;
    const { messaging, consumer } = setup(
      vi.fn().mockReturnValue(new Promise((_, rej) => (fail = rej))),
    );
    consumer.onApplicationBootstrap();
    consumer.onModuleDestroy();
    fail(new Error('down'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(messaging.consume).toHaveBeenCalledTimes(1);
  });
});
