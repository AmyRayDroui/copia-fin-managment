import { ApolloLink } from '@apollo/client';
import { Observable } from 'rxjs';
import {
  createDemoBackend,
  SUBSCRIPTION_FIELDS,
  type DemoBackend,
} from './backend';
import {
  demoBudgets,
  demoHouseholds,
  demoMe,
  demoMonthSummary,
} from './fixtures';

/** Answers the dashboard's operations from the fake fixtures; `undefined` = not a demo operation. */
export function resolveDemo(
  operationName: string | undefined,
  variables: Record<string, unknown>,
): Record<string, unknown> | undefined {
  switch (operationName) {
    case 'Me':
      return demoMe();
    case 'MyHouseholds':
      return demoHouseholds();
    case 'UpdateLocale':
      return { updateLocale: { id: 'demo-user', locale: variables['locale'] } };
    case 'MonthSummary':
      return demoMonthSummary(String(variables['month']));
    case 'Budgets':
      return demoBudgets(String(variables['month']));
    default:
      return undefined;
  }
}

/** DEV ONLY: a terminating link that stands in for the API (see README "Demo mode"). */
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
        const data =
          backend.resolve(operation.operationName, operation.variables) ??
          resolveDemo(operation.operationName, operation.variables);
        if (data === undefined)
          subscriber.error(
            new Error(`Demo mode has no data for ${operation.operationName}`),
          );
        else {
          subscriber.next({ data });
          subscriber.complete();
        }
      }, latencyMs);
      return () => clearTimeout(timer);
    });
  });
}
