-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateTable
CREATE TABLE "bookings" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "staff_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'PENDING',
    "service_name_ar" TEXT NOT NULL,
    "service_price" DECIMAL(12,2) NOT NULL,
    "discountable_amount" DECIMAL(12,2) NOT NULL,
    "discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discount_source" TEXT,
    "discount_reference" TEXT,
    "delivery_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "vat_rate" DECIMAL(5,4) NOT NULL,
    "vat_amount" DECIMAL(12,2) NOT NULL,
    "total_payable" DECIMAL(12,2) NOT NULL,
    "pricing_breakdown" JSONB NOT NULL,
    "customer_notes" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_user_id" TEXT,
    "cancellation_reason" TEXT,
    "cancellation_fee_percent" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_addons" (
    "booking_id" TEXT NOT NULL,
    "addon_id" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,

    CONSTRAINT "booking_addons_pkey" PRIMARY KEY ("booking_id","addon_id")
);

-- CreateIndex
CREATE INDEX "bookings_staff_id_date_idx" ON "bookings"("staff_id", "date");

-- CreateIndex
CREATE INDEX "bookings_customer_id_created_at_idx" ON "bookings"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "bookings_status_date_idx" ON "bookings"("status", "date");

-- CreateIndex
CREATE INDEX "booking_addons_addon_id_idx" ON "booking_addons"("addon_id");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_addons" ADD CONSTRAINT "booking_addons_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_addons" ADD CONSTRAINT "booking_addons_addon_id_fkey" FOREIGN KEY ("addon_id") REFERENCES "service_addons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- P4: data guards. Not modelled in Prisma (CHECK constraints).
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_time_order" CHECK ("starts_at" < "ends_at");
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_duration_positive" CHECK ("duration_minutes" > 0);
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_amounts_non_negative" CHECK ("discountable_amount" >= 0 AND "discount_amount" >= 0 AND "delivery_fee" >= 0 AND "vat_amount" >= 0 AND "total_payable" >= 0);
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_cancellation_fee_range" CHECK ("cancellation_fee_percent" IS NULL OR "cancellation_fee_percent" BETWEEN 0 AND 100);
