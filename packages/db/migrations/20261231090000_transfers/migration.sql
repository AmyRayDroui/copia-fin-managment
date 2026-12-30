-- CreateEnum
CREATE TYPE "TransactionKind" AS ENUM ('regular', 'transfer');

-- AlterTable: every existing row stays regular, so no total changes.
ALTER TABLE "Transaction" ADD COLUMN     "counterpartAccountId" TEXT,
ADD COLUMN     "kind" "TransactionKind" NOT NULL DEFAULT 'regular',
ADD COLUMN     "transferPairId" TEXT;

-- CreateIndex
CREATE INDEX "Transaction_householdId_kind_date_idx" ON "Transaction"("householdId", "kind", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_transferPairId_accountId_key" ON "Transaction"("transferPairId", "accountId");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_counterpartAccountId_fkey" FOREIGN KEY ("counterpartAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- By hand (Prisma has no CHECK): only a transfer points at another account or is paired.
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_transfer_fields_check"
  CHECK ("kind" = 'transfer' OR ("counterpartAccountId" IS NULL AND "transferPairId" IS NULL));
