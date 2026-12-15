import { Tenant, type TenantContext } from '@hl/tenancy/server';
import {
  Body,
  Catch,
  Controller,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  Post,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
  type CanActivate,
  type ExceptionFilter,
  type ArgumentsHost,
  type ExecutionContext,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { GraphQLError } from 'graphql';
import { MAX_UPLOAD_BYTES } from '../shared/index.js';
import { ImportsService } from './imports.service.js';
import { API_OPTIONS, type ApiOptions } from './options.js';
import { RateLimiter } from './rate-limiter.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });

export const UPLOADS_PER_MINUTE = 10;

type Req = {
  headers: Record<string, string | undefined>;
  tenant?: TenantContext;
};

/**
 * Same bearer-token auth as GraphQL (the app wires IdentityService behind `authenticate`);
 * the tenant goes on the request exactly like on the GraphQL context, then a per-household rate limit.
 */
@Injectable()
export class ImportsGuard implements CanActivate {
  private readonly limiter = new RateLimiter(UPLOADS_PER_MINUTE, 60_000);

  constructor(@Inject(API_OPTIONS) private readonly opts: ApiOptions) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Req>();
    const tenant = await this.opts.authenticate(req.headers['authorization']);
    if (!this.limiter.allow(tenant.householdId))
      throw fail('IMPORT_RATE_LIMITED');
    req.tenant = tenant;
    return true;
  }
}

const STATUS: Record<string, number> = {
  UNAUTHENTICATED: 401,
  ACCOUNT_NOT_FOUND: 404,
  IMPORT_FILE_TYPE: 415,
  IMPORT_FILE_TOO_LARGE: 413,
  IMPORT_RATE_LIMITED: 429,
  IMPORT_QUEUE_UNAVAILABLE: 503,
};

/** Every error on this endpoint is `{ code }` (clients translate, SPEC §11), including multer's. */
@Catch(HttpException, GraphQLError)
export class ImportsExceptionFilter implements ExceptionFilter {
  catch(error: HttpException | GraphQLError, host: ArgumentsHost) {
    let code: string;
    let status: number;
    if (error instanceof GraphQLError) {
      code = String(error.extensions['code'] ?? 'INVALID_IMPORT');
      status = STATUS[code] ?? 400;
    } else {
      status = error.getStatus();
      code = status === 413 ? 'IMPORT_FILE_TOO_LARGE' : 'INVALID_IMPORT';
    }
    host
      .switchToHttp()
      .getResponse<{ status(n: number): { json(b: unknown): void } }>()
      .status(status)
      .json({ code });
  }
}

interface UploadedBlob {
  originalname: string;
  buffer: Buffer;
}

@Controller('imports')
@UseGuards(ImportsGuard)
@UseFilters(ImportsExceptionFilter)
export class ImportsController {
  constructor(
    @Inject(ImportsService) private readonly imports: ImportsService,
  ) {}

  /** multipart: `file` (.xlsx/.csv, <= 10 MB), `accountId`, optional `source`. householdId comes only from the token. */
  @Post()
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5, parts: 8 },
    }),
  )
  async upload(
    @Tenant() tenant: TenantContext,
    @UploadedFile() file: UploadedBlob | undefined,
    @Body() body: { accountId?: string; source?: string } | undefined,
  ) {
    if (!file) throw fail('IMPORT_FILE_REQUIRED');
    const id = await this.imports.upload(tenant, {
      accountId:
        typeof body?.accountId === 'string' ? body.accountId : undefined,
      source: typeof body?.source === 'string' ? body.source : undefined,
      filename: file.originalname,
      data: file.buffer,
    });
    return { id };
  }
}
