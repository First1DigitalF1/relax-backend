-- CreateTable
CREATE TABLE "automatic_discounts" (
    "id" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "kind" "DiscountKind" NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "start_date" DATE,
    "end_date" DATE,
    "min_eligible_amount" DECIMAL(12,2),
    "max_discount_amount" DECIMAL(12,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "automatic_discounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "automatic_discounts_active_idx" ON "automatic_discounts"("active");
