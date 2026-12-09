-- AlterTable
ALTER TABLE "PurchaseRecord" ADD COLUMN     "requestId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseRecord_requestId_key" ON "PurchaseRecord"("requestId");
