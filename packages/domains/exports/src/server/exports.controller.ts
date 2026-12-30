import { isLocale } from '@hl/i18n';
import { Tenant, type TenantContext } from '@hl/tenancy/server';
import {
  Body,
  Catch,
  Controller,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  Param,
  Post,
  StreamableFile,
  UseFilters,
  UseGuards,
  type ArgumentsHost,
  type CanActivate,
  type ExceptionFilter,
  type ExecutionContext,
} from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { Readable } from 'node:stream';
import {
  exportKinds,
  type ExportFilter,
  type ExportKind,
} from '../shared/index.js';
import { ExportsService } from './exports.service.js';

const fail = (code: string) => new GraphQLError(code, { extensions: { code } });

export interface ExportsOptions {
  /** Port the app provides: the same bearer-token auth as GraphQL. */
  authenticate: (authorization: string | undefined) => Promise<TenantContext>;
}
export const OPTIONS = Symbol('EXPORTS_OPTIONS');

/** The tenant goes on the request exactly like on the GraphQL context. */
@Injectable()
export class ExportsGuard implements CanActivate {
  constructor(@Inject(OPTIONS) private readonly opts: ExportsOptions) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      tenant?: TenantContext;
    }>();
    req.tenant = await this.opts.authenticate(req.headers['authorization']);
    return true;
  }
}

const STATUS: Record<string, number> = {
  UNAUTHENTICATED: 401,
  EXPORT_NOT_FOUND: 404,
};

/** Every error on this endpoint is `{ code }`, like on `POST /imports`. */
@Catch(HttpException, GraphQLError)
export class ExportsExceptionFilter implements ExceptionFilter {
  catch(error: HttpException | GraphQLError, host: ArgumentsHost) {
    const code =
      error instanceof GraphQLError
        ? String(error.extensions['code'])
        : 'INVALID_EXPORT';
    host
      .switchToHttp()
      .getResponse<{ status(n: number): { json(b: unknown): void } }>()
      .status(
        error instanceof GraphQLError
          ? (STATUS[code] ?? 400)
          : error.getStatus(),
      )
      .json({ code });
  }
}

const FILTERS = [
  'from',
  'to',
  'accountId',
  'categoryId',
  'kind',
  'text',
] as const;

/** Only the known fields, and only as text; the ledger checks what they mean. */
export function readFilter(body: unknown): ExportFilter {
  const given = (body as { filter?: Record<string, unknown> } | undefined)
    ?.filter;
  return Object.fromEntries(
    FILTERS.flatMap((k) => {
      const v = given?.[k];
      return typeof v === 'string' && v !== '' ? [[k, v]] : [];
    }),
  );
}

@Controller('exports')
@UseGuards(ExportsGuard)
@UseFilters(ExportsExceptionFilter)
export class ExportsController {
  constructor(
    @Inject(ExportsService) private readonly exports: ExportsService,
  ) {}

  /**
   * One CSV file. A POST with a JSON body (`locale`, `filter`), so that what someone searched for
   * does not end up in a server's access log.
   */
  @Post(':kind')
  @HttpCode(200)
  async download(
    @Tenant() tenant: TenantContext,
    @Param('kind') kind: string,
    @Body() body: { locale?: unknown } | undefined,
  ): Promise<StreamableFile> {
    if (!(exportKinds as readonly string[]).includes(kind))
      throw fail('EXPORT_NOT_FOUND');
    const locale =
      typeof body?.locale === 'string' && isLocale(body.locale)
        ? body.locale
        : 'en';
    const lines = await this.exports.csv(
      tenant,
      kind as ExportKind,
      locale,
      readFilter(body),
    );
    const file = new StreamableFile(Readable.from(lines), {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="copia-${kind}.csv"`,
    });
    // By default a failure halfway ends the response normally, and half a file looks complete.
    file.setErrorHandler((_error, res) => {
      (res as unknown as { destroy(): void }).destroy();
    });
    return file;
  }
}
