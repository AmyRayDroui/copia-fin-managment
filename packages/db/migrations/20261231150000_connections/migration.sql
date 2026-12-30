-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "mergedDraftKey" TEXT;

-- CreateTable
CREATE TABLE "PairingCode" (
    "codeHash" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "draftAccountId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PairingCode_pkey" PRIMARY KEY ("codeHash")
);

-- CreateTable
CREATE TABLE "ConnectionLink" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "peerUrl" TEXT NOT NULL,
    "secretEncrypted" BYTEA NOT NULL,
    "draftAccountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnectedAt" TIMESTAMP(3),

    CONSTRAINT "ConnectionLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "deadAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InboxEvent" (
    "linkId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboxEvent_pkey" PRIMARY KEY ("linkId","eventId")
);

-- CreateIndex
CREATE INDEX "PairingCode_householdId_idx" ON "PairingCode"("householdId");

-- CreateIndex
CREATE INDEX "ConnectionLink_householdId_idx" ON "ConnectionLink"("householdId");

-- CreateIndex
CREATE INDEX "OutboxEvent_deliveredAt_deadAt_nextAttemptAt_idx" ON "OutboxEvent"("deliveredAt", "deadAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_linkId_subject_createdAt_idx" ON "OutboxEvent"("linkId", "subject", "createdAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_householdId_idx" ON "OutboxEvent"("householdId");

-- CreateIndex
CREATE INDEX "InboxEvent_householdId_idx" ON "InboxEvent"("householdId");

-- AddForeignKey
ALTER TABLE "PairingCode" ADD CONSTRAINT "PairingCode_draftAccountId_fkey" FOREIGN KEY ("draftAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectionLink" ADD CONSTRAINT "ConnectionLink_draftAccountId_fkey" FOREIGN KEY ("draftAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "ConnectionLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InboxEvent" ADD CONSTRAINT "InboxEvent_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "ConnectionLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- By hand (Prisma has no CHECK)
-- A draft is always an ordinary purchase: a transfer needs a person, who confirms it first.
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_draft_check"
  CHECK ("origin" <> 'draft' OR "kind" = 'regular');
