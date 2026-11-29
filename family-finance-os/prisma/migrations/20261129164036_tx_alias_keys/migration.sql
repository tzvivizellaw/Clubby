-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "aliasKeys" TEXT[] DEFAULT ARRAY[]::TEXT[];
