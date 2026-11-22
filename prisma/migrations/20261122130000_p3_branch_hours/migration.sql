-- CreateTable
CREATE TABLE "branch_hours" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,

    CONSTRAINT "branch_hours_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "branch_hours_branch_id_weekday_idx" ON "branch_hours"("branch_id", "weekday");

-- AddForeignKey
ALTER TABLE "branch_hours" ADD CONSTRAINT "branch_hours_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- P3: data guards (same rules as staff_weekly_shifts). Not modelled in Prisma (CHECK constraints).
ALTER TABLE "branch_hours" ADD CONSTRAINT "branch_hours_weekday_range" CHECK ("weekday" BETWEEN 0 AND 6);
ALTER TABLE "branch_hours" ADD CONSTRAINT "branch_hours_time_order" CHECK ("start_time" < "end_time");
