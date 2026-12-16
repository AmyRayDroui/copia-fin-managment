import { ApolloLink } from '@apollo/client';
import { Observable } from 'rxjs';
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

/** DEV/TEST ONLY: a terminating link that stands in for the API (see README "Demo mode"). */
export function createDemoLink(latencyMs = 250): ApolloLink {
  return new ApolloLink(
    (operation) =>
      new Observable((subscriber) => {
        const data = resolveDemo(operation.operationName, operation.variables);
        const timer = setTimeout(() => {
          if (data === undefined) {
            subscriber.error(
              new Error(`Demo mode has no data for ${operation.operationName}`),
            );
          } else {
            subscriber.next({ data });
            subscriber.complete();
          }
        }, latencyMs);
        return () => clearTimeout(timer);
      }),
  );
}
