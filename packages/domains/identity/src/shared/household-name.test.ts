import { describe, expect, it } from 'vitest';
import { householdName } from './index.js';

const member = (userId: string, role: string, displayName: string | null) => ({
  userId,
  role,
  displayName,
});

describe('householdName', () => {
  it('is "mine" for an owner, else named after an owner who has a name', () => {
    const members = [
      member('a', 'owner', null),
      member('b', 'owner', 'Noa'),
      member('c', 'member', 'Dana'),
    ];
    expect(householdName({ members }, 'a')).toEqual({ key: 'mine' });
    expect(householdName({ members }, 'c')).toEqual({ key: 'of', name: 'Noa' });
    expect(householdName({ members: [members[0]!, members[2]!] }, 'c')).toEqual(
      { key: 'shared' },
    );
  });
});
