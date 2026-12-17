// DEV ONLY. `__DEV__` is a constant `false` in production bundles, so Metro drops this branch and the
// `require` in it: the demo data and link are never shipped (README "Demo mode").
import type { ComponentType, ReactNode } from 'react';

/* eslint-disable @typescript-eslint/no-require-imports -- a conditional require is what lets Metro drop it */
export const DemoRoot: ComponentType<{ children: ReactNode }> | null =
  __DEV__ && process.env.EXPO_PUBLIC_HL_DEMO === '1'
    ? (require('./root') as typeof import('./root')).DemoRoot
    : null;
