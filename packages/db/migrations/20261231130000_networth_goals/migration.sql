-- CreateEnum
CREATE TYPE "HoldingKind" AS ENUM ('property', 'vehicle', 'savings', 'investment', 'pension', 'other_asset', 'loan', 'mortgage', 'other_debt');

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "openingBalance" DECIMAL(14,2),
ADD COLUMN     "openingDate" DATE;

-- CreateTable
CREATE TABLE "Goal" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "target" DECIMAL(14,2) NOT NULL,
    "targetDate" DATE,
    "linkedAccountId" TEXT,
    "linkedHoldingId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Goal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoalContribution" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "goalId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoalContribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BalanceCheck" (
    "householdId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "balance" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BalanceCheck_pkey" PRIMARY KEY ("accountId","date")
);

-- CreateTable
CREATE TABLE "Holding" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "kind" "HoldingKind" NOT NULL,
    "name" TEXT NOT NULL,
    "closedOn" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Holding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Valuation" (
    "householdId" TEXT NOT NULL,
    "holdingId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "Valuation_pkey" PRIMARY KEY ("holdingId","date")
);

-- CreateIndex
CREATE INDEX "Goal_householdId_idx" ON "Goal"("householdId");

-- CreateIndex
CREATE INDEX "GoalContribution_goalId_date_idx" ON "GoalContribution"("goalId", "date");

-- CreateIndex
CREATE INDEX "BalanceCheck_householdId_idx" ON "BalanceCheck"("householdId");

-- CreateIndex
CREATE INDEX "Holding_householdId_idx" ON "Holding"("householdId");

-- CreateIndex
CREATE INDEX "Valuation_householdId_idx" ON "Valuation"("householdId");

-- AddForeignKey
ALTER TABLE "Goal" ADD CONSTRAINT "Goal_linkedAccountId_fkey" FOREIGN KEY ("linkedAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Goal" ADD CONSTRAINT "Goal_linkedHoldingId_fkey" FOREIGN KEY ("linkedHoldingId") REFERENCES "Holding"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoalContribution" ADD CONSTRAINT "GoalContribution_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "Goal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceCheck" ADD CONSTRAINT "BalanceCheck_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Valuation" ADD CONSTRAINT "Valuation_holdingId_fkey" FOREIGN KEY ("holdingId") REFERENCES "Holding"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- By hand (Prisma has no CHECK)
ALTER TABLE "Account" ADD CONSTRAINT "Account_opening_check"
  CHECK (("openingBalance" IS NULL) = ("openingDate" IS NULL));
ALTER TABLE "Valuation" ADD CONSTRAINT "Valuation_value_check" CHECK ("value" >= 0);
ALTER TABLE "Goal" ADD CONSTRAINT "Goal_values_check"
  CHECK ("target" > 0 AND ("linkedAccountId" IS NULL OR "linkedHoldingId" IS NULL));
