-- AlterTable
ALTER TABLE "WalletTransaction" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'confirmed',
ADD COLUMN "provider" TEXT,
ADD COLUMN "providerReference" TEXT,
ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE UNIQUE INDEX "WalletTransaction_providerReference_key" ON "WalletTransaction"("providerReference");
