-- AlterEnum
ALTER TYPE "WalletTransactionType" ADD VALUE 'CREDIT_GIFT_CARD';

-- AlterTable
ALTER TABLE "wallet_transactions" ADD COLUMN     "gift_card_id" TEXT;

-- CreateTable
CREATE TABLE "gift_cards" (
    "id" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "code_last4" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "expires_on" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "redeemed_at" TIMESTAMPTZ(3),
    "redeemed_by_user_id" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "gift_cards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gift_cards_code_hash_key" ON "gift_cards"("code_hash");

-- CreateIndex
CREATE INDEX "gift_cards_active_redeemed_at_idx" ON "gift_cards"("active", "redeemed_at");

-- CreateIndex
CREATE INDEX "gift_cards_created_at_idx" ON "gift_cards"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transactions_gift_card_id_key" ON "wallet_transactions"("gift_card_id");

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_gift_card_id_fkey" FOREIGN KEY ("gift_card_id") REFERENCES "gift_cards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_cards" ADD CONSTRAINT "gift_cards_redeemed_by_user_id_fkey" FOREIGN KEY ("redeemed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
