-- DropIndex
DROP INDEX "FirmwareRelease_target_version_key";

-- AlterTable
ALTER TABLE "FirmwareRelease" ADD COLUMN     "chip" TEXT NOT NULL DEFAULT 'desconocido';

-- CreateIndex
CREATE UNIQUE INDEX "FirmwareRelease_target_version_chip_key" ON "FirmwareRelease"("target", "version", "chip");

