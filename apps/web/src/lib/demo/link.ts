import { ApolloLink } from '@apollo/client';
import { Observable } from 'rxjs';
import {
  createDemoBackend,
  SUBSCRIPTION_FIELDS,
  type DemoBackend,
} from './backend';
import {
  DEMO_CATEGORIES,
  demoBudgets,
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
    case 'UpdateLocale':
      return { updateLocale: { id: 'demo-user', locale: variables['locale'] } };
    case 'Categories':
      return { categories: DEMO_CATEGORIES };
    case 'MonthSummary':
      return demoMonthSummary(String(variables['month']));
    case 'Budgets':
      return demoBudgets(String(variables['month']));
    case 'SetBudget': {
      const { categoryId, month, planned } = variables['input'] as {
        categoryId: string;
        month: string;
        planned: number;
      };
      return {
        setBudget: {
          categoryId,
          month,
          planned,
          actual: 0,
          remaining: planned,
        },
      };
    }
    default:
      return undefined;
  }
}

/**
 * DEV/TEST ONLY: a terminating link that stands in for the API (see README "Demo mode").
 * Stateful operations (ledger, imports, settings) and subscriptions come from the backend.
 */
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
          const data = backend.resolve(
            operation.operationName,
            operation.variables,
            resolveDemo,
          );
          if (data === undefined) {
            subscriber.error(
              new Error(`Demo mode has no data for ${operation.operationName}`),
            );
          } else {
            subscriber.next({ data });
            subscriber.complete();
          }
        } catch (error) {
          // An API-style error, so the UI's code -> message mapping is exercised too.
          const code = (error as { code?: string }).code;
          if (!code) throw error;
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
