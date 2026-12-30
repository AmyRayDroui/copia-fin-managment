-- CreateEnum
CREATE TYPE "TransactionOrigin" AS ENUM ('import', 'manual');

-- AlterTable: every existing row came from an import (or the seed).
ALTER TABLE "Transaction" ADD COLUMN     "origin" "TransactionOrigin" NOT NULL DEFAULT 'import';
