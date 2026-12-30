import type { PrismaClient } from './generated/client.js';

/**
 * Deletes every row of every table that has a `householdId`, rows that point at others first. The
 * list comes from the database itself, so a table added later is covered without anyone having to
 * remember it. Call it inside a transaction: all or nothing.
 */
export async function deleteHouseholdRows(
  tx: Pick<PrismaClient, '$queryRaw' | '$executeRawUnsafe'>,
  householdId: string,
): Promise<void> {
  const tables = await tx.$queryRaw<{ name: string }[]>`
    SELECT table_name::text AS name FROM information_schema.columns
    WHERE table_schema = current_schema() AND column_name = 'householdId'`;
  const links = await tx.$queryRaw<{ child: string; parent: string }[]>`
    SELECT child.relname::text AS child, parent.relname::text AS parent
    FROM pg_constraint f
    JOIN pg_class child ON child.oid = f.conrelid
    JOIN pg_class parent ON parent.oid = f.confrelid
    WHERE f.contype = 'f' AND f.conrelid <> f.confrelid`;
  const left = new Set(tables.map((t) => t.name));
  while (left.size > 0) {
    const free = [...left].filter(
      (t) => !links.some((l) => l.parent === t && left.has(l.child)),
    );
    if (free.length === 0) throw new Error('Tables point at each other');
    for (const table of free) {
      // The name comes from the catalog above, never from a caller.
      await tx.$executeRawUnsafe(
        `DELETE FROM "${table}" WHERE "householdId" = $1`,
        householdId,
      );
      left.delete(table);
    }
  }
}
