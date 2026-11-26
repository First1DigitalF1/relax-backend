-- W2-F4 RBAC: roles, permissions, role_permissions and user_roles (role assignments of ADMIN accounts).
-- Generated offline with prisma migrate diff (schema -> schema); partial unique index and seed added by hand.

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "description_ar" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" TEXT NOT NULL,
    "permission_id" TEXT NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "branch_id" TEXT,
    "assigned_by_user_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "user_roles_user_id_idx" ON "user_roles"("user_id");

-- CreateIndex
CREATE INDEX "user_roles_branch_id_idx" ON "user_roles"("branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_user_id_role_id_branch_id_key" ON "user_roles"("user_id", "role_id", "branch_id");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_assigned_by_user_id_fkey" FOREIGN KEY ("assigned_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One global (branch_id NULL) assignment per user and role: the Prisma unique key treats NULLs as distinct.
CREATE UNIQUE INDEX "user_roles_user_id_role_id_global_key" ON "user_roles"("user_id", "role_id") WHERE "branch_id" IS NULL;

-- Seed: 6 system roles, the permission catalog and the role -> permission links (src/rbac/permissions.ts).
-- Idempotent (ON CONFLICT DO NOTHING). No user row is read or written: existing ADMIN accounts have no role
-- assignment and therefore keep full access (legacy SYSTEM_ADMIN).
INSERT INTO "roles" ("id", "key", "name_ar", "system", "created_at", "updated_at") VALUES
  ('role_system_admin', 'SYSTEM_ADMIN', 'مدير النظام', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('role_management', 'MANAGEMENT', 'الإدارة', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('role_customer_service', 'CUSTOMER_SERVICE', 'خدمة العملاء', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('role_accountant', 'ACCOUNTANT', 'المحاسب', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('role_supervisor', 'SUPERVISOR', 'المشرف', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('role_branch_manager', 'BRANCH_MANAGER', 'مدير الفرع', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "permissions" ("id", "key", "description_ar", "created_at") VALUES
  ('perm_bookings_read', 'bookings:read', 'عرض الحجوزات', CURRENT_TIMESTAMP),
  ('perm_bookings_create', 'bookings:create', 'إضافة الحجوزات', CURRENT_TIMESTAMP),
  ('perm_bookings_update', 'bookings:update', 'تعديل الحجوزات', CURRENT_TIMESTAMP),
  ('perm_bookings_cancel', 'bookings:cancel', 'إلغاء الحجوزات', CURRENT_TIMESTAMP),
  ('perm_payments_read', 'payments:read', 'عرض المدفوعات', CURRENT_TIMESTAMP),
  ('perm_payments_confirm', 'payments:confirm', 'تأكيد المدفوعات', CURRENT_TIMESTAMP),
  ('perm_payments_reject', 'payments:reject', 'رفض المدفوعات', CURRENT_TIMESTAMP),
  ('perm_staff_read', 'staff:read', 'عرض الأخصائيات', CURRENT_TIMESTAMP),
  ('perm_staff_create', 'staff:create', 'إضافة الأخصائيات', CURRENT_TIMESTAMP),
  ('perm_staff_update', 'staff:update', 'تعديل الأخصائيات', CURRENT_TIMESTAMP),
  ('perm_staff_deactivate', 'staff:deactivate', 'إيقاف وإعادة تفعيل الأخصائيات', CURRENT_TIMESTAMP),
  ('perm_staff_accounts', 'staff:accounts', 'إدارة حسابات الدخول الأخصائيات', CURRENT_TIMESTAMP),
  ('perm_clients_read', 'clients:read', 'عرض العميلات', CURRENT_TIMESTAMP),
  ('perm_services_read', 'services:read', 'عرض الخدمات', CURRENT_TIMESTAMP),
  ('perm_services_create', 'services:create', 'إضافة الخدمات', CURRENT_TIMESTAMP),
  ('perm_services_update', 'services:update', 'تعديل الخدمات', CURRENT_TIMESTAMP),
  ('perm_services_delete', 'services:delete', 'حذف الخدمات', CURRENT_TIMESTAMP),
  ('perm_categories_read', 'categories:read', 'عرض تصنيفات الخدمات', CURRENT_TIMESTAMP),
  ('perm_categories_create', 'categories:create', 'إضافة تصنيفات الخدمات', CURRENT_TIMESTAMP),
  ('perm_categories_update', 'categories:update', 'تعديل تصنيفات الخدمات', CURRENT_TIMESTAMP),
  ('perm_categories_delete', 'categories:delete', 'حذف تصنيفات الخدمات', CURRENT_TIMESTAMP),
  ('perm_add_ons_read', 'add-ons:read', 'عرض الإضافات', CURRENT_TIMESTAMP),
  ('perm_add_ons_create', 'add-ons:create', 'إضافة الإضافات', CURRENT_TIMESTAMP),
  ('perm_add_ons_update', 'add-ons:update', 'تعديل الإضافات', CURRENT_TIMESTAMP),
  ('perm_add_ons_delete', 'add-ons:delete', 'حذف الإضافات', CURRENT_TIMESTAMP),
  ('perm_packages_read', 'packages:read', 'عرض الباقات', CURRENT_TIMESTAMP),
  ('perm_packages_create', 'packages:create', 'إضافة الباقات', CURRENT_TIMESTAMP),
  ('perm_packages_update', 'packages:update', 'تعديل الباقات', CURRENT_TIMESTAMP),
  ('perm_packages_delete', 'packages:delete', 'حذف الباقات', CURRENT_TIMESTAMP),
  ('perm_branches_read', 'branches:read', 'عرض الفروع', CURRENT_TIMESTAMP),
  ('perm_branches_create', 'branches:create', 'إضافة الفروع', CURRENT_TIMESTAMP),
  ('perm_branches_update', 'branches:update', 'تعديل الفروع', CURRENT_TIMESTAMP),
  ('perm_cities_read', 'cities:read', 'عرض المدن', CURRENT_TIMESTAMP),
  ('perm_cities_create', 'cities:create', 'إضافة المدن', CURRENT_TIMESTAMP),
  ('perm_cities_update', 'cities:update', 'تعديل المدن', CURRENT_TIMESTAMP),
  ('perm_reviews_read', 'reviews:read', 'عرض التقييمات', CURRENT_TIMESTAMP),
  ('perm_reviews_moderate', 'reviews:moderate', 'نشر وإخفاء التقييمات', CURRENT_TIMESTAMP),
  ('perm_commissions_read', 'commissions:read', 'عرض العمولات', CURRENT_TIMESTAMP),
  ('perm_commissions_pay', 'commissions:pay', 'تسجيل دفع العمولات', CURRENT_TIMESTAMP),
  ('perm_coupons_read', 'coupons:read', 'عرض الكوبونات', CURRENT_TIMESTAMP),
  ('perm_coupons_create', 'coupons:create', 'إضافة الكوبونات', CURRENT_TIMESTAMP),
  ('perm_coupons_update', 'coupons:update', 'تعديل الكوبونات', CURRENT_TIMESTAMP),
  ('perm_offers_read', 'offers:read', 'عرض العروض التلقائية', CURRENT_TIMESTAMP),
  ('perm_offers_create', 'offers:create', 'إضافة العروض التلقائية', CURRENT_TIMESTAMP),
  ('perm_offers_update', 'offers:update', 'تعديل العروض التلقائية', CURRENT_TIMESTAMP),
  ('perm_gift_cards_read', 'gift-cards:read', 'عرض بطاقات الهدايا', CURRENT_TIMESTAMP),
  ('perm_gift_cards_create', 'gift-cards:create', 'إضافة بطاقات الهدايا', CURRENT_TIMESTAMP),
  ('perm_gift_cards_update', 'gift-cards:update', 'تعديل بطاقات الهدايا', CURRENT_TIMESTAMP),
  ('perm_gift_cards_cancel', 'gift-cards:cancel', 'إلغاء بطاقات الهدايا', CURRENT_TIMESTAMP),
  ('perm_loyalty_read', 'loyalty:read', 'عرض برنامج الولاء', CURRENT_TIMESTAMP),
  ('perm_loyalty_adjust', 'loyalty:adjust', 'تعديل إعدادات برنامج الولاء', CURRENT_TIMESTAMP),
  ('perm_wallet_read', 'wallet:read', 'عرض المحافظ', CURRENT_TIMESTAMP),
  ('perm_wallet_credit', 'wallet:credit', 'إضافة رصيد المحافظ', CURRENT_TIMESTAMP),
  ('perm_holidays_read', 'holidays:read', 'عرض الإجازات الرسمية', CURRENT_TIMESTAMP),
  ('perm_holidays_create', 'holidays:create', 'إضافة الإجازات الرسمية', CURRENT_TIMESTAMP),
  ('perm_holidays_update', 'holidays:update', 'تعديل الإجازات الرسمية', CURRENT_TIMESTAMP),
  ('perm_holidays_delete', 'holidays:delete', 'حذف الإجازات الرسمية', CURRENT_TIMESTAMP),
  ('perm_audit_log_read', 'audit-log:read', 'عرض سجل التدقيق', CURRENT_TIMESTAMP),
  ('perm_reports_read', 'reports:read', 'عرض التقارير', CURRENT_TIMESTAMP),
  ('perm_settings_read', 'settings:read', 'عرض الإعدادات', CURRENT_TIMESTAMP),
  ('perm_settings_update', 'settings:update', 'تعديل الإعدادات', CURRENT_TIMESTAMP),
  ('perm_roles_read', 'roles:read', 'عرض الأدوار والصلاحيات', CURRENT_TIMESTAMP),
  ('perm_roles_assign', 'roles:assign', 'إسناد الأدوار والصلاحيات', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id" FROM (VALUES
  ('SYSTEM_ADMIN', 'bookings:read'),
  ('SYSTEM_ADMIN', 'bookings:create'),
  ('SYSTEM_ADMIN', 'bookings:update'),
  ('SYSTEM_ADMIN', 'bookings:cancel'),
  ('SYSTEM_ADMIN', 'payments:read'),
  ('SYSTEM_ADMIN', 'payments:confirm'),
  ('SYSTEM_ADMIN', 'payments:reject'),
  ('SYSTEM_ADMIN', 'staff:read'),
  ('SYSTEM_ADMIN', 'staff:create'),
  ('SYSTEM_ADMIN', 'staff:update'),
  ('SYSTEM_ADMIN', 'staff:deactivate'),
  ('SYSTEM_ADMIN', 'staff:accounts'),
  ('SYSTEM_ADMIN', 'clients:read'),
  ('SYSTEM_ADMIN', 'services:read'),
  ('SYSTEM_ADMIN', 'services:create'),
  ('SYSTEM_ADMIN', 'services:update'),
  ('SYSTEM_ADMIN', 'services:delete'),
  ('SYSTEM_ADMIN', 'categories:read'),
  ('SYSTEM_ADMIN', 'categories:create'),
  ('SYSTEM_ADMIN', 'categories:update'),
  ('SYSTEM_ADMIN', 'categories:delete'),
  ('SYSTEM_ADMIN', 'add-ons:read'),
  ('SYSTEM_ADMIN', 'add-ons:create'),
  ('SYSTEM_ADMIN', 'add-ons:update'),
  ('SYSTEM_ADMIN', 'add-ons:delete'),
  ('SYSTEM_ADMIN', 'packages:read'),
  ('SYSTEM_ADMIN', 'packages:create'),
  ('SYSTEM_ADMIN', 'packages:update'),
  ('SYSTEM_ADMIN', 'packages:delete'),
  ('SYSTEM_ADMIN', 'branches:read'),
  ('SYSTEM_ADMIN', 'branches:create'),
  ('SYSTEM_ADMIN', 'branches:update'),
  ('SYSTEM_ADMIN', 'cities:read'),
  ('SYSTEM_ADMIN', 'cities:create'),
  ('SYSTEM_ADMIN', 'cities:update'),
  ('SYSTEM_ADMIN', 'reviews:read'),
  ('SYSTEM_ADMIN', 'reviews:moderate'),
  ('SYSTEM_ADMIN', 'commissions:read'),
  ('SYSTEM_ADMIN', 'commissions:pay'),
  ('SYSTEM_ADMIN', 'coupons:read'),
  ('SYSTEM_ADMIN', 'coupons:create'),
  ('SYSTEM_ADMIN', 'coupons:update'),
  ('SYSTEM_ADMIN', 'offers:read'),
  ('SYSTEM_ADMIN', 'offers:create'),
  ('SYSTEM_ADMIN', 'offers:update'),
  ('SYSTEM_ADMIN', 'gift-cards:read'),
  ('SYSTEM_ADMIN', 'gift-cards:create'),
  ('SYSTEM_ADMIN', 'gift-cards:update'),
  ('SYSTEM_ADMIN', 'gift-cards:cancel'),
  ('SYSTEM_ADMIN', 'loyalty:read'),
  ('SYSTEM_ADMIN', 'loyalty:adjust'),
  ('SYSTEM_ADMIN', 'wallet:read'),
  ('SYSTEM_ADMIN', 'wallet:credit'),
  ('SYSTEM_ADMIN', 'holidays:read'),
  ('SYSTEM_ADMIN', 'holidays:create'),
  ('SYSTEM_ADMIN', 'holidays:update'),
  ('SYSTEM_ADMIN', 'holidays:delete'),
  ('SYSTEM_ADMIN', 'audit-log:read'),
  ('SYSTEM_ADMIN', 'reports:read'),
  ('SYSTEM_ADMIN', 'settings:read'),
  ('SYSTEM_ADMIN', 'settings:update'),
  ('SYSTEM_ADMIN', 'roles:read'),
  ('SYSTEM_ADMIN', 'roles:assign'),
  ('MANAGEMENT', 'bookings:read'),
  ('MANAGEMENT', 'payments:read'),
  ('MANAGEMENT', 'staff:read'),
  ('MANAGEMENT', 'clients:read'),
  ('MANAGEMENT', 'services:read'),
  ('MANAGEMENT', 'categories:read'),
  ('MANAGEMENT', 'add-ons:read'),
  ('MANAGEMENT', 'packages:read'),
  ('MANAGEMENT', 'branches:read'),
  ('MANAGEMENT', 'cities:read'),
  ('MANAGEMENT', 'reviews:read'),
  ('MANAGEMENT', 'commissions:read'),
  ('MANAGEMENT', 'coupons:read'),
  ('MANAGEMENT', 'offers:read'),
  ('MANAGEMENT', 'gift-cards:read'),
  ('MANAGEMENT', 'loyalty:read'),
  ('MANAGEMENT', 'wallet:read'),
  ('MANAGEMENT', 'holidays:read'),
  ('MANAGEMENT', 'audit-log:read'),
  ('MANAGEMENT', 'reports:read'),
  ('MANAGEMENT', 'roles:read'),
  ('MANAGEMENT', 'bookings:create'),
  ('MANAGEMENT', 'bookings:update'),
  ('MANAGEMENT', 'bookings:cancel'),
  ('MANAGEMENT', 'staff:create'),
  ('MANAGEMENT', 'staff:update'),
  ('MANAGEMENT', 'staff:deactivate'),
  ('MANAGEMENT', 'staff:accounts'),
  ('CUSTOMER_SERVICE', 'bookings:read'),
  ('CUSTOMER_SERVICE', 'bookings:update'),
  ('CUSTOMER_SERVICE', 'clients:read'),
  ('CUSTOMER_SERVICE', 'reviews:read'),
  ('CUSTOMER_SERVICE', 'reviews:moderate'),
  ('ACCOUNTANT', 'payments:read'),
  ('ACCOUNTANT', 'payments:confirm'),
  ('ACCOUNTANT', 'payments:reject'),
  ('ACCOUNTANT', 'commissions:read'),
  ('ACCOUNTANT', 'commissions:pay'),
  ('ACCOUNTANT', 'reports:read'),
  ('ACCOUNTANT', 'bookings:read'),
  ('SUPERVISOR', 'staff:read'),
  ('SUPERVISOR', 'staff:update'),
  ('SUPERVISOR', 'bookings:read'),
  ('SUPERVISOR', 'bookings:update'),
  ('SUPERVISOR', 'reports:read'),
  ('BRANCH_MANAGER', 'staff:read'),
  ('BRANCH_MANAGER', 'staff:update'),
  ('BRANCH_MANAGER', 'bookings:read'),
  ('BRANCH_MANAGER', 'bookings:update'),
  ('BRANCH_MANAGER', 'reports:read')
) AS v("role_key", "permission_key")
JOIN "roles" r ON r."key" = v."role_key"
JOIN "permissions" p ON p."key" = v."permission_key"
ON CONFLICT DO NOTHING;
