/** What `deleteHousehold` wants to hear, so that no stray call can delete anything. */
export const DELETE_CONFIRMATION = 'DELETE';

/** How to name a household for one of its members: their own, or after one of its owners. */
export function householdName(
  household: {
    members: readonly {
      userId: string;
      role: string;
      displayName: string | null;
    }[];
  },
  userId: string,
): { key: 'mine' } | { key: 'of'; name: string } | { key: 'shared' } {
  const owners = household.members.filter((m) => m.role === 'owner');
  if (owners.some((m) => m.userId === userId)) return { key: 'mine' };
  const name = owners.find((m) => m.displayName)?.displayName;
  return name ? { key: 'of', name } : { key: 'shared' };
}
