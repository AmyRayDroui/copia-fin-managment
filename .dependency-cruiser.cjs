// Boundary rules from SPEC §5. Paths are unanchored (`(^|/)packages/...`) so the
// self-test fixture under tools/ can mirror the layout and trip the same rules.
const P = '(?:^|/)packages/';

// §5 "May depend on" table (besides the kernel, which every domain may use).
const mayDependOn = {
  identity: [],
  accounts: ['identity'],
  ledger: ['accounts'],
  categorization: ['ledger'],
  budgeting: ['ledger'],
  ingestion: ['accounts', 'ledger', 'categorization'],
  insights: ['ledger', 'budgeting'],
  bills: ['accounts', 'ledger'],
  networth: ['accounts', 'ledger'],
  goals: ['networth'],
  exports: ['accounts', 'ledger', 'bills', 'networth', 'goals'],
  connections: ['identity', 'accounts', 'ledger', 'bills'],
};

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'kernel-imports-no-domain',
      severity: 'error',
      comment: 'The kernel is generic and never imports a domain.',
      from: { path: `${P}kernel/` },
      to: { path: `${P}domains/` },
    },
    ...Object.entries(mayDependOn).map(([domain, deps]) => ({
      name: `domain-dag-${domain}`,
      severity: 'error',
      comment: `${domain} may only depend on: kernel${deps.map((d) => `, ${d}`).join('')}.`,
      from: { path: `${P}domains/${domain}/` },
      to: {
        path: `${P}domains/`,
        pathNot: `${P}domains/(${[domain, ...deps].join('|')})/`,
      },
    })),
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'client-imports-no-server',
      severity: 'error',
      comment: 'src/client must never import src/server.',
      from: { path: '(?:^|/)src/client/' },
      to: { path: '(?:^|/)src/server/' },
    },
    {
      name: 'web-imports-no-server',
      severity: 'error',
      comment:
        "The web app uses the domains' src/shared and src/client entry points, never their src/server (kernel/i18n/server, the catalog loader, is its only server-side import).",
      from: { path: '(?:^|/)apps/web/' },
      to: { path: `${P}domains/[^/]+/src/server/` },
    },
    {
      name: 'mobile-imports-no-server',
      severity: 'error',
      comment:
        "The mobile app uses the domains' src/shared and src/client entry points (and the catalogs), never their src/server, the database, or NestJS.",
      from: { path: '(?:^|/)apps/mobile/' },
      to: {
        path: [
          `${P}domains/[^/]+/src/server/`,
          `${P}db/`,
          '(?:^|/)node_modules/@nestjs/',
        ],
      },
    },
    {
      name: 'no-deep-imports',
      severity: 'error',
      comment:
        "Use another package's public entry points only (src/<shared|server|client>/index.ts).",
      from: { path: `(?:^|/)((?:packages/(?:kernel|domains)|apps)/[^/]+)/` },
      to: {
        path: `${P}(?:kernel|domains)/[^/]+/`,
        pathNot: [
          `(?:^|/)$1/`,
          `${P}(?:kernel|domains)/[^/]+/src/(?:shared|server|client)/index\\.ts$`,
          // The i18n catalogs are public (SPEC §11): mobile bundles them as `@hl/<pkg>/locales/<locale>.json`.
          `${P}(?:kernel|domains)/[^/]+/locales/[a-z]+\\.json$`,
        ],
      },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      comment:
        'Also catches deep imports by package name (e.g. @hl/ledger/src/x): the exports map rejects them.',
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(?:^|/)(?:dist|generated|node_modules|\\.next)/' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      // "source" resolves workspace packages to their src, so lint needs no build.
      conditionNames: ['source', 'import', 'require', 'node', 'default'],
    },
  },
};
