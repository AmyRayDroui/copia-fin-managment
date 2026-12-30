import {
  Body,
  Catch,
  Controller,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Req,
  UseFilters,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { ConnectionsService } from './connections.service.js';

const STATUS: Record<string, number> = {
  INVALID_SIGNATURE: 401,
  CONNECTIONS_OFF: 404,
};

/** Every refusal is `{ code }`, and says no more than that. */
@Catch(HttpException, GraphQLError)
export class IntegrationsExceptionFilter implements ExceptionFilter {
  catch(error: HttpException | GraphQLError, host: ArgumentsHost) {
    const code =
      error instanceof GraphQLError
        ? String(error.extensions['code'])
        : 'INVALID_REQUEST';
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

/** For other apps, not for people: no session, but a code or a signature. */
@Controller('integrations')
@UseFilters(IntegrationsExceptionFilter)
export class IntegrationsController {
  constructor(
    @Inject(ConnectionsService) private readonly service: ConnectionsService,
  ) {}

  @Post('pair')
  @HttpCode(200)
  pair(@Body() body: unknown) {
    return this.service.pair(body);
  }

  /** The app must be created with `rawBody: true`: the signature is over the bytes as they came. */
  @Post('events/:linkId')
  @HttpCode(202)
  async event(
    @Param('linkId') linkId: string,
    @Headers('x-hh-timestamp') timestamp: string | undefined,
    @Headers('x-hh-signature') signature: string | undefined,
    @Req() req: { rawBody?: Buffer },
  ): Promise<void> {
    await this.service.receive(
      linkId,
      { timestamp, signature },
      req.rawBody ?? Buffer.alloc(0),
    );
  }
}
