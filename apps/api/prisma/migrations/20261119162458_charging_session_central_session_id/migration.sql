-- AlterTable
ALTER TABLE "ChargingSession" ADD COLUMN     "centralSessionId" TEXT;

-- CreateIndex
CREATE INDEX "ChargingSession_siteId_chargerId_centralSessionId_idx" ON "ChargingSession"("siteId", "chargerId", "centralSessionId");
