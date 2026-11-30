-- Slice 2: package bookings (one visit, package price/duration) and request keys for safe booking retries.
-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "package_id" TEXT,
ADD COLUMN     "request_key" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "bookings_customer_id_request_key_key" ON "bookings"("customer_id", "request_key");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "service_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

