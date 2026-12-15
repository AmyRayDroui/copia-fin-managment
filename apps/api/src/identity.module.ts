import { IdentityModule } from '@hl/identity/server';
import { ConfigService } from '@nestjs/config';
import type { Env } from './env.js';

// One shared instance: imported by AppModule and by the GraphQL module (WS auth needs the service).
export const identityModule = IdentityModule.registerAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>) => {
    const get = <K extends keyof Env>(key: K) =>
      config.get(key, { infer: true });
    return {
      databaseUrl: get('DATABASE_URL'),
      auth: {
        nodeEnv: get('NODE_ENV'),
        provider: get('AUTH_PROVIDER'),
        fakeSecret: get('FAKE_AUTH_SECRET'),
        clerk: {
          jwtKey: get('CLERK_JWT_KEY'),
          authorizedParties: get('CLERK_AUTHORIZED_PARTIES'),
          audience: get('CLERK_AUDIENCE'),
        },
      },
    };
  },
});
