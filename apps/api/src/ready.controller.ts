import { MessagingService } from '@hl/messaging/server';
import {
  Controller,
  Get,
  Inject,
  Logger,
  ServiceUnavailableException,
  type OnModuleDestroy,
} from '@nestjs/common';

/** Provides the connection `GET /ready` pings (apps/api builds it from DATABASE_URL). */
export const READY_DB = Symbol('READY_DB');
export interface ReadyDb {
  $queryRaw(query: TemplateStringsArray): Promise<unknown>;
  $disconnect(): Promise<void>;
}

const CHECK_TIMEOUT_MS = 3000;

async function check(name: string, probe: () => Promise<unknown>) {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      probe(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('timed out')),
          CHECK_TIMEOUT_MS,
        );
      }),
    ]);
    return 'up' as const;
  } catch (err) {
    // The reason goes to the log only: responses never carry driver errors or connection strings.
    new Logger('Ready').warn(
      `${name} check failed: ${err instanceof Error ? err.name : 'error'}`,
    );
    return 'down' as const;
  } finally {
    clearTimeout(timer);
  }
}

/** Readiness (dependencies reachable). `/health` stays the dependency-free liveness probe. */
@Controller('ready')
export class ReadyController implements OnModuleDestroy {
  constructor(
    @Inject(READY_DB) private readonly db: ReadyDb,
    private readonly messaging: MessagingService,
  ) {}

  @Get()
  async check() {
    const [database, rabbitmq] = await Promise.all([
      check('database', () => this.db.$queryRaw`SELECT 1`),
      check('rabbitmq', () => this.messaging.ping()),
    ]);
    const body = {
      status: database === 'up' && rabbitmq === 'up' ? 'ok' : 'unavailable',
      checks: { database, rabbitmq },
    };
    if (body.status !== 'ok') throw new ServiceUnavailableException(body);
    return body;
  }

  async onModuleDestroy() {
    await this.db.$disconnect();
  }
}
