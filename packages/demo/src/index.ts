// DEV/TEST ONLY: the fake API behind the web and mobile demo modes. Both apps load it behind a
// build-time condition, so it never ships. FAKE data only (SPEC §13).
export {
  createDemoBackend,
  SUBSCRIPTION_FIELDS,
  type DemoBackend,
  type DemoBackendOptions,
} from './backend.js';
export { parseCsv } from './imports.js';
export { createDemoLink } from './link.js';
export { DEMO_MONTHS } from './seed.js';
