-- AlterTable
ALTER TABLE "Rule" ADD COLUMN     "transferAccountId" TEXT,
ALTER COLUMN "categoryId" DROP NOT NULL;

-- By hand (Prisma has no CHECK): a rule does exactly one thing.
ALTER TABLE "Rule" ADD CONSTRAINT "Rule_one_target_check"
  CHECK (num_nonnulls("categoryId", "transferAccountId") = 1);

-- CreateTable
CREATE TABLE "DismissedSuggestion" (
    "householdId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DismissedSuggestion_pkey" PRIMARY KEY ("householdId","key")
);
