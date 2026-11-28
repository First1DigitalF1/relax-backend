-- Blocked periods: closures with exact times for one branch or all branches (no new bookings inside them).
-- Generated offline with prisma migrate diff (schema -> schema); CHECK constraints added by hand.

-- CreateTable
CREATE TABLE "blocked_periods" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "blocked_periods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "blocked_periods_starts_at_ends_at_idx" ON "blocked_periods"("starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "blocked_periods_branch_id_starts_at_idx" ON "blocked_periods"("branch_id", "starts_at");

-- AddForeignKey
ALTER TABLE "blocked_periods" ADD CONSTRAINT "blocked_periods_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocked_periods" ADD CONSTRAINT "blocked_periods_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A period must end after it starts; the reason is short (the API validates both too).
ALTER TABLE "blocked_periods" ADD CONSTRAINT "blocked_periods_range" CHECK ("ends_at" > "starts_at");
ALTER TABLE "blocked_periods" ADD CONSTRAINT "blocked_periods_reason_length" CHECK ("reason" IS NULL OR char_length("reason") <= 200);
