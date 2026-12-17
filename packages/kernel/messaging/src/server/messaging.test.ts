import type { ConsumeMessage } from 'amqplib';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { connect } = vi.hoisted(() => ({ connect: vi.fn() }));
vi.mock('amqplib', () => ({ connect }));

import {
  DLX,
  EVENTS_EXCHANGE,
  MESSAGING_URL,
  MessagingModule,
  MessagingService,
} from './index.js';

type Handler = (msg: ConsumeMessage | null) => unknown;

function fakeBroker() {
  const consumers = new Map<string, Handler>();
  const channel = {
    assertExchange: vi.fn(async () => ({})),
    assertQueue: vi.fn(async (name: string) => ({
      queue: name || 'amq.gen-1',
    })),
    bindQueue: vi.fn(async () => ({})),
    checkExchange: vi.fn(async () => ({})),
    publish: vi.fn(() => true),
    sendToQueue: vi.fn(() => true),
    prefetch: vi.fn(async () => ({})),
    ack: vi.fn(),
    nack: vi.fn(),
    consume: vi.fn(async (queue: string, cb: Handler) => {
      consumers.set(queue, cb);
      return { consumerTag: 't' };
    }),
  };
  const conn = {
    createChannel: vi.fn(async () => channel),
    close: vi.fn(async () => {}),
  };
  connect.mockResolvedValue(conn);
  return { channel, conn, consumers };
}

const msg = (
  body: unknown,
  headers?: Record<string, unknown>,
  routingKey = 'a.b',
) =>
  ({
    content: Buffer.from(
      typeof body === 'string' ? body : JSON.stringify(body),
    ),
    properties: { headers },
    fields: { routingKey },
  }) as unknown as ConsumeMessage;

const opts = {
  name: 'q',
  bindings: ['a.#', 'b.*'],
  maxAttempts: 3,
  backoffMs: 250,
};

let broker: ReturnType<typeof fakeBroker>;
let svc: MessagingService;
beforeEach(() => {
  connect.mockReset();
  broker = fakeBroker();
  svc = new MessagingService('amqp://test');
});

describe('connection', () => {
  it('connects lazily, asserts exchanges once and reuses the channel', async () => {
    expect(connect).not.toHaveBeenCalled();
    await svc.publish('a', {});
    await svc.publish('b', {});
    expect(connect).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledWith('amqp://test');
    expect(broker.conn.createChannel).toHaveBeenCalledTimes(1);
    expect(broker.channel.assertExchange).toHaveBeenCalledWith(
      'events',
      'topic',
      {
        durable: true,
      },
    );
    expect(broker.channel.assertExchange).toHaveBeenCalledWith(
      'dlx',
      'direct',
      {
        durable: true,
      },
    );
    expect(broker.channel.assertExchange).toHaveBeenCalledTimes(2);
  });

  it('opens a single connection when first calls are concurrent', async () => {
    await Promise.all([
      svc.publish('a', {}),
      svc.publish('b', {}),
      svc.publish('c', {}),
    ]);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('retries the connection on the next call after a failure', async () => {
    connect.mockRejectedValueOnce(new Error('refused'));
    await expect(svc.publish('a', {})).rejects.toThrow('refused');
    await expect(svc.publish('a', {})).resolves.toBeUndefined();
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it('ping round-trips on the channel and reconnects after a failure', async () => {
    await expect(svc.ping()).resolves.toBeUndefined();
    expect(broker.channel.checkExchange).toHaveBeenCalledWith('events');
    broker.channel.checkExchange.mockRejectedValueOnce(new Error('closed'));
    await expect(svc.ping()).rejects.toThrow('closed');
    await expect(svc.ping()).resolves.toBeUndefined();
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it('ping rejects when the broker is unreachable', async () => {
    connect.mockRejectedValueOnce(new Error('refused'));
    await expect(svc.ping()).rejects.toThrow('refused');
  });

  it('closes the connection on destroy, and is a no-op if never connected', async () => {
    await svc.onModuleDestroy();
    expect(broker.conn.close).not.toHaveBeenCalled();
    await svc.publish('a', {});
    await svc.onModuleDestroy();
    expect(broker.conn.close).toHaveBeenCalledTimes(1);
  });
});

describe('publish', () => {
  it('publishes persistent JSON to the events exchange with the routing key', async () => {
    await svc.publish('ledger.entry.created', { id: 1, name: 'שלום' });
    const [exchange, key, body, options] = broker.channel.publish.mock
      .calls[0] as unknown as [string, string, Buffer, object];
    expect(exchange).toBe(EVENTS_EXCHANGE);
    expect(key).toBe('ledger.entry.created');
    expect(JSON.parse(body.toString())).toEqual({ id: 1, name: 'שלום' });
    expect(options).toEqual({
      persistent: true,
      contentType: 'application/json',
    });
  });
});

describe('consume topology', () => {
  it('declares dlq, retry (ttl -> default exchange -> queue) and main queue, then binds', async () => {
    await svc.consume(opts, async () => {});
    const c = broker.channel;
    expect(c.assertQueue).toHaveBeenCalledWith('q.dlq', { durable: true });
    expect(c.bindQueue).toHaveBeenCalledWith('q.dlq', DLX, 'q');
    expect(c.assertQueue).toHaveBeenCalledWith('q.retry', {
      durable: true,
      messageTtl: 250,
      deadLetterExchange: '',
      deadLetterRoutingKey: 'q',
    });
    expect(c.assertQueue).toHaveBeenCalledWith('q', {
      durable: true,
      deadLetterExchange: DLX,
      deadLetterRoutingKey: 'q',
    });
    expect(c.bindQueue).toHaveBeenCalledWith('q', EVENTS_EXCHANGE, 'a.#');
    expect(c.bindQueue).toHaveBeenCalledWith('q', EVENTS_EXCHANGE, 'b.*');
    expect(c.consume).toHaveBeenCalledWith('q', expect.any(Function));
  });

  it('binds nothing extra for an empty bindings list', async () => {
    await svc.consume({ ...opts, bindings: [] }, async () => {});
    expect(broker.channel.bindQueue).toHaveBeenCalledTimes(1); // only the dlq
  });
});

describe('consume delivery', () => {
  const start = async (
    handler: (p: unknown) => Promise<void>,
    o = opts,
  ): Promise<Handler> => {
    await svc.consume(o, handler);
    return broker.consumers.get(o.name)!;
  };

  it('ignores a null message (consumer cancelled)', async () => {
    const handler = vi.fn();
    const deliver = await start(handler);
    await deliver(null);
    expect(handler).not.toHaveBeenCalled();
    expect(broker.channel.ack).not.toHaveBeenCalled();
  });

  it('passes the parsed payload to the handler and acks on success', async () => {
    const handler = vi.fn(async () => {});
    const deliver = await start(handler);
    const m = msg({ n: 1 });
    await deliver(m);
    expect(handler).toHaveBeenCalledWith({ n: 1 });
    expect(broker.channel.ack).toHaveBeenCalledWith(m);
    expect(broker.channel.sendToQueue).not.toHaveBeenCalled();
    expect(broker.channel.nack).not.toHaveBeenCalled();
  });

  it('on first failure schedules a retry with x-attempt 2 and acks the original', async () => {
    const deliver = await start(async () => {
      throw new Error('boom');
    });
    const m = msg({ n: 1 });
    await deliver(m);
    expect(broker.channel.sendToQueue).toHaveBeenCalledWith(
      'q.retry',
      m.content,
      {
        persistent: true,
        headers: { 'x-attempt': 2 },
      },
    );
    expect(broker.channel.ack).toHaveBeenCalledWith(m);
    expect(broker.channel.nack).not.toHaveBeenCalled();
  });

  it('counts attempts up to maxAttempts, then dead-letters without requeue', async () => {
    const handler = vi.fn(async () => {
      throw new Error('boom');
    });
    const deliver = await start(handler);
    const results: string[] = [];
    for (const attempt of [undefined, 2, 3]) {
      broker.channel.sendToQueue.mockClear();
      broker.channel.nack.mockClear();
      await deliver(msg({}, attempt ? { 'x-attempt': attempt } : undefined));
      results.push(broker.channel.nack.mock.calls.length ? 'dlq' : 'retry');
    }
    expect(results).toEqual(['retry', 'retry', 'dlq']);
    expect(handler).toHaveBeenCalledTimes(3);
    expect(broker.channel.nack).toHaveBeenCalledWith(
      expect.anything(),
      false,
      false,
    );
    expect(broker.channel.sendToQueue).not.toHaveBeenCalled(); // last round: no retry
  });

  it('dead-letters straight away when maxAttempts is 1', async () => {
    const deliver = await start(
      async () => {
        throw new Error('x');
      },
      { ...opts, maxAttempts: 1 },
    );
    await deliver(msg({}));
    expect(broker.channel.nack).toHaveBeenCalledTimes(1);
    expect(broker.channel.sendToQueue).not.toHaveBeenCalled();
  });

  it('dead-letters when the attempt header already exceeds maxAttempts', async () => {
    const deliver = await start(async () => {
      throw new Error('x');
    });
    await deliver(msg({}, { 'x-attempt': 99 }));
    expect(broker.channel.nack).toHaveBeenCalledTimes(1);
  });

  it('treats a string x-attempt header as a number', async () => {
    const deliver = await start(async () => {
      throw new Error('x');
    });
    await deliver(msg({}, { 'x-attempt': '2' }));
    expect(broker.channel.sendToQueue).toHaveBeenCalledWith(
      'q.retry',
      expect.anything(),
      expect.objectContaining({ headers: { 'x-attempt': 3 } }),
    );
  });

  it('treats an unparseable body as a handler failure (retry, handler not called)', async () => {
    const handler = vi.fn(async () => {});
    const deliver = await start(handler);
    await deliver(msg('{not json'));
    expect(handler).not.toHaveBeenCalled();
    expect(broker.channel.sendToQueue).toHaveBeenCalledTimes(1);
  });
});

describe('declareQueue, prefetch and onDead', () => {
  it('declareQueue asserts the dlq and main queue and binds, without consuming', async () => {
    await svc.declareQueue('q', ['a.#']);
    const c = broker.channel;
    expect(c.assertQueue).toHaveBeenCalledWith('q.dlq', { durable: true });
    expect(c.bindQueue).toHaveBeenCalledWith('q', EVENTS_EXCHANGE, 'a.#');
    expect(c.consume).not.toHaveBeenCalled();
  });

  it('sets the prefetch only when asked to', async () => {
    await svc.consume(opts, async () => {});
    expect(broker.channel.prefetch).not.toHaveBeenCalled();
    await svc.consume({ ...opts, prefetch: 2 }, async () => {});
    expect(broker.channel.prefetch).toHaveBeenCalledWith(2);
  });

  it('calls onDead with the payload before dead-lettering, and survives it throwing', async () => {
    const onDead = vi.fn(async () => {
      throw new Error('db down');
    });
    await svc.consume({ ...opts, maxAttempts: 1, onDead }, async () => {
      throw new Error('boom');
    });
    await broker.consumers.get('q')!(msg({ n: 7 }));
    expect(onDead).toHaveBeenCalledWith({ n: 7 }, expect.any(Error));
    expect(broker.channel.nack).toHaveBeenCalledTimes(1);
  });

  it('does not call onDead while retries remain', async () => {
    const onDead = vi.fn();
    await svc.consume({ ...opts, onDead }, async () => {
      throw new Error('boom');
    });
    await broker.consumers.get('q')!(msg({}));
    expect(onDead).not.toHaveBeenCalled();
  });
});

describe('subscribe', () => {
  it('uses an exclusive auto-delete server-named queue, binds each key, consumes with noAck', async () => {
    await svc.subscribe(['x.#', 'y.created'], () => {});
    const c = broker.channel;
    expect(c.assertQueue).toHaveBeenCalledWith('', {
      exclusive: true,
      autoDelete: true,
    });
    expect(c.bindQueue).toHaveBeenCalledWith(
      'amq.gen-1',
      EVENTS_EXCHANGE,
      'x.#',
    );
    expect(c.bindQueue).toHaveBeenCalledWith(
      'amq.gen-1',
      EVENTS_EXCHANGE,
      'y.created',
    );
    expect(c.consume).toHaveBeenCalledWith('amq.gen-1', expect.any(Function), {
      noAck: true,
    });
  });

  it('delivers payload and routing key, ignores null messages', async () => {
    const handler = vi.fn();
    await svc.subscribe(['#'], handler);
    const deliver = broker.consumers.get('amq.gen-1')!;
    deliver(null);
    deliver(msg({ householdId: 'A' }, undefined, 'x.changed'));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ householdId: 'A' }, 'x.changed');
  });
});

describe('MessagingModule', () => {
  it('forRoot provides the url and the service globally', () => {
    const mod = MessagingModule.forRoot({ url: 'amqp://x' });
    expect(mod.module).toBe(MessagingModule);
    expect(mod.providers).toContainEqual({
      provide: MESSAGING_URL,
      useValue: 'amqp://x',
    });
    expect(mod.providers).toContain(MessagingService);
    expect(mod.exports).toEqual([MessagingService]);
  });
});
