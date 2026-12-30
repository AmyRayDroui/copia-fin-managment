-- CreateEnum
CREATE TYPE "BillClosing" AS ENUM ('paid', 'skipped');

-- CreateTable
CREATE TABLE "Bill" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "accountId" TEXT,
    "categoryId" TEXT,
    "expectedAmount" DECIMAL(14,2) NOT NULL,
    "isEstimate" BOOLEAN NOT NULL DEFAULT false,
    "everyMonths" INTEGER NOT NULL DEFAULT 1,
    "dayOfMonth" INTEGER NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "matchPattern" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillOccurrence" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "transactionId" TEXT,
    "closedAs" "BillClosing",
    "rejected" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "BillOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DismissedBillSuggestion" (
    "householdId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DismissedBillSuggestion_pkey" PRIMARY KEY ("householdId","key")
);

-- CreateIndex
CREATE INDEX "Bill_householdId_idx" ON "Bill"("householdId");

-- CreateIndex
CREATE UNIQUE INDEX "BillOccurrence_transactionId_key" ON "BillOccurrence"("transactionId");

-- CreateIndex
CREATE INDEX "BillOccurrence_householdId_dueDate_idx" ON "BillOccurrence"("householdId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "BillOccurrence_billId_dueDate_key" ON "BillOccurrence"("billId", "dueDate");

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillOccurrence" ADD CONSTRAINT "BillOccurrence_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillOccurrence" ADD CONSTRAINT "BillOccurrence_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- By hand (Prisma has no CHECK)
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_values_check"
  CHECK ("expectedAmount" > 0 AND "everyMonths" >= 1 AND "dayOfMonth" BETWEEN 1 AND 31);
-- Paid by a transaction, or closed by hand: never both, so losing the transaction makes it due.
ALTER TABLE "BillOccurrence" ADD CONSTRAINT "BillOccurrence_one_state_check"
  CHECK ("transactionId" IS NULL OR "closedAs" IS NULL);
