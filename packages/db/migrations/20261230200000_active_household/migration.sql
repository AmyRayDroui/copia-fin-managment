-- AlterTable
ALTER TABLE "User" ADD COLUMN     "activeHouseholdId" TEXT,
ADD COLUMN     "displayName" TEXT;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_activeHouseholdId_fkey" FOREIGN KEY ("activeHouseholdId") REFERENCES "Household"("id") ON DELETE SET NULL ON UPDATE CASCADE;
