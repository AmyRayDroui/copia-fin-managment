import type { GraphQLFormattedError } from 'graphql';

/** Every error leaves the API with `extensions.code` (clients translate it, SPEC §11). */
export const formatError = (
  formatted: GraphQLFormattedError,
): GraphQLFormattedError => ({
  ...formatted,
  extensions: {
    ...formatted.extensions,
    code: formatted.extensions?.['code'] ?? 'INTERNAL_SERVER_ERROR',
  },
});
