import { ApolloLink } from '@apollo/client';
import { Observable } from 'rxjs';
import {
  createDemoBackend,
  SUBSCRIPTION_FIELDS,
  type DemoBackend,
} from './backend.js';

/** DEV/TEST ONLY: a terminating Apollo link that answers from the demo backend. */
export function createDemoLink(
  latencyMs = 250,
  backend: DemoBackend = createDemoBackend(),
): ApolloLink {
  return new ApolloLink((operation) => {
    const name = operation.operationName ?? '';
    const field = SUBSCRIPTION_FIELDS[name];
    if (field)
      return new Observable((subscriber) =>
        backend.subscribe(name, (payload) =>
          subscriber.next({ data: { [field]: payload } }),
        ),
      );
    return new Observable((subscriber) => {
      const timer = setTimeout(() => {
        try {
          const data = backend.resolve(name, operation.variables);
          if (!data) throw new Error(`Demo mode has no data for ${name}`);
          // A copy, as over a network: later changes to the backend's rows must not leak out.
          subscriber.next({ data: JSON.parse(JSON.stringify(data)) as object });
          subscriber.complete();
        } catch (error) {
          const code = (error as { code?: string }).code;
          if (!code) return subscriber.error(error);
          subscriber.next({
            errors: [{ message: code, extensions: { code } }],
          });
          subscriber.complete();
        }
      }, latencyMs);
      return () => clearTimeout(timer);
    });
  });
}
