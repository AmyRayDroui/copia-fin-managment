// Proves the boundary rules bite: depcruise must FAIL on the fixture, once per expected rule.
import { spawnSync } from 'node:child_process';

const expected = [
  'kernel-imports-no-domain',
  'domain-dag-accounts',
  'no-circular',
  'client-imports-no-server',
  'web-imports-no-server',
  'mobile-imports-no-server',
  'no-deep-imports',
  'not-to-unresolvable',
];
const r = spawnSync(
  'depcruise',
  ['tools/boundary-fixture', '--config', '-T', 'err'],
  {
    encoding: 'utf8',
  },
);
if (r.status === 0) {
  console.error(
    'boundaries selftest FAILED: depcruise passed on the violating fixture',
  );
  process.exit(1);
}
const missed = expected.filter((n) => !r.stdout.includes(`error ${n}:`));
if (missed.length) {
  console.error(
    `boundaries selftest FAILED: rules that did not fire: ${missed.join(', ')}`,
  );
  process.exit(1);
}
console.log(
  `boundaries selftest ok: depcruise exits ${r.status} on the fixture, all ${expected.length} rules fired`,
);
