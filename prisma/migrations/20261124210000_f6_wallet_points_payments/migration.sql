-- CreateEnum
CREATE TYPE "WalletTransactionType" AS ENUM ('CREDIT_ADMIN', 'DEBIT_PAYMENT');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PaymentMethod" ADD VALUE 'WALLET';
ALTER TYPE "PaymentMethod" ADD VALUE 'LOYALTY_POINTS';

-- AlterEnum
ALTER TYPE "LoyaltyTransactionType" ADD VALUE 'REDEEMED';

-- AlterTable
ALTER TABLE "loyalty_transactions" ADD COLUMN     "amount_sar" DECIMAL(12,2),
ADD COLUMN     "payment_id" TEXT,
ADD COLUMN     "point_value_sar" DECIMAL(8,4),
ADD COLUMN     "points_paid_amount" DECIMAL(12,2),
ALTER COLUMN "eligible_amount" DROP NOT NULL,
ALTER COLUMN "points_per_sar" DROP NOT NULL;

-- AlterTable
ALTER TABLE "loyalty_settings" ADD COLUMN     "min_redeem_points" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "point_value_sar" DECIMAL(8,4) NOT NULL DEFAULT 0.05;

-- CreateTable
CREATE TABLE "wallet_transactions" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "type" "WalletTransactionType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "payment_id" TEXT,
    "reason" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transactions_payment_id_key" ON "wallet_transactions"("payment_id");

-- CreateIndex
CREATE INDEX "wallet_transactions_customer_id_created_at_idx" ON "wallet_transactions"("customer_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_transactions_payment_id_key" ON "loyalty_transactions"("payment_id");

-- AddForeignKey
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
