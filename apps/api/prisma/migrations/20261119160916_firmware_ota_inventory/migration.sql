-- CreateEnum
CREATE TYPE "FirmwareTarget" AS ENUM ('central', 'charger');

-- AlterTable
ALTER TABLE "Charger" ADD COLUMN     "fwVersion" TEXT,
ADD COLUMN     "lastSeenAt" TIMESTAMP(3),
ADD COLUMN     "lastState" TEXT,
ADD COLUMN     "mode" TEXT,
ADD COLUMN     "online" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "centralFwVersion" TEXT;

-- CreateTable
CREATE TABLE "FirmwareRelease" (
    "id" TEXT NOT NULL,
    "target" "FirmwareTarget" NOT NULL,
    "version" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storagePath" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FirmwareRelease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OtaDeployment" (
    "id" SERIAL NOT NULL,
    "otaId" INTEGER NOT NULL,
    "siteId" TEXT NOT NULL,
    "releaseId" TEXT NOT NULL,
    "target" "FirmwareTarget" NOT NULL,
    "chargerId" INTEGER,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "progressPct" INTEGER NOT NULL DEFAULT 0,
    "errorCode" INTEGER NOT NULL DEFAULT 0,
    "reportedVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OtaDeployment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FirmwareRelease_target_version_key" ON "FirmwareRelease"("target", "version");

-- CreateIndex
CREATE INDEX "OtaDeployment_siteId_createdAt_idx" ON "OtaDeployment"("siteId", "createdAt");

-- CreateIndex
CREATE INDEX "OtaDeployment_otaId_idx" ON "OtaDeployment"("otaId");

-- AddForeignKey
ALTER TABLE "OtaDeployment" ADD CONSTRAINT "OtaDeployment_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OtaDeployment" ADD CONSTRAINT "OtaDeployment_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "FirmwareRelease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
