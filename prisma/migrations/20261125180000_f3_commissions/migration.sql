-- W2-F3 commissions: one staff commission per COMPLETED + PAID booking; the row carries the payout status.
-- Generated offline with prisma migrate diff (schema -> schema); CHECK constraints added by hand.

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('EARNED', 'PAID');

-- CreateTable
CREATE TABLE "commissions" (
    "id" TEXT NOT NULL,
    "staff_id" TEXT NOT NULL,
    "booking_id" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "rate" DECIMAL(5,2) NOT NULL,
    "basis" DECIMAL(12,2) NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'EARNED',
    "earned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ(3),
    "paid_by_user_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "commissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "commissions_booking_id_key" ON "commissions"("booking_id");

-- CreateIndex
CREATE INDEX "commissions_staff_id_status_idx" ON "commissions"("staff_id", "status");

-- CreateIndex
CREATE INDEX "commissions_status_earned_at_idx" ON "commissions"("status", "earned_at");

-- CreateIndex
CREATE INDEX "commissions_staff_id_earned_at_idx" ON "commissions"("staff_id", "earned_at");

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_paid_by_user_id_fkey" FOREIGN KEY ("paid_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Amount never negative; rate is a percentage 0..100 (the API computes both; these guard any writer).
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_amount_non_negative" CHECK ("amount" >= 0);
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_rate_range" CHECK ("rate" >= 0 AND "rate" <= 100);
-- A PAID commission always records when and by whom it was paid.
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_paid_fields" CHECK ("status" <> 'PAID' OR ("paid_at" IS NOT NULL AND "paid_by_user_id" IS NOT NULL));
