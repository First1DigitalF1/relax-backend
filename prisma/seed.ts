/**
 * Idempotent seed (safe to re-run). Data copied from the frontend mock `src/data/cities.ts`,
 * keeping the same ids so not-yet-migrated mock data (bookings, staff) still matches.
 * The first admin comes from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD in .env (never hard-coded).
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import argon2 from 'argon2';
import { PrismaClient } from '../src/generated/prisma/client.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const cities = [
  { id: 'city-riyadh', nameAr: 'الرياض', nameEn: 'Riyadh', deliveryFee: 0, sortOrder: 1,
    neighborhoods: ['النرجس', 'الملقا', 'حطين', 'الياسمين', 'العليا', 'السفارات', 'قرطبة'] },
  { id: 'city-jeddah', nameAr: 'جدة', nameEn: 'Jeddah', deliveryFee: 0, sortOrder: 2,
    neighborhoods: ['الشاطئ', 'أبحر', 'الروضة', 'الحمراء', 'المحمدية', 'السلامة'] },
  { id: 'city-dammam', nameAr: 'الدمام', nameEn: 'Dammam', deliveryFee: 25, sortOrder: 3,
    neighborhoods: ['الشاطئ الغربي', 'الفيصلية', 'الخبر الشمالية', 'العقربية', 'الحزام الذهبي'] },
  { id: 'city-makkah', nameAr: 'مكة المكرمة', nameEn: 'Makkah', deliveryFee: 30, sortOrder: 4,
    neighborhoods: ['الشوقية', 'العزيزية', 'النسيم', 'بطحاء قريش', 'العوالي'] },
];

const branches = [
  { id: 'branch-riyadh', cityId: 'city-riyadh', nameAr: 'الرياض', nameEn: 'Riyadh', phone: '+966112345678',
    addressAr: 'طريق أنس بن مالك، حي الملقا، الرياض', workingHoursSummaryAr: 'السبت - الخميس: 9:00 ص - 11:00 م' },
  { id: 'branch-dammam', cityId: 'city-dammam', nameAr: 'الدمام والخبر', nameEn: 'Dammam & Khobar', phone: '+966135711706',
    addressAr: 'طريق الملك فيصل، حي الشاطئ، الخبر', workingHoursSummaryAr: 'السبت - الجمعة: 10:00 ص - 11:00 م' },
  { id: 'branch-jeddah', cityId: 'city-jeddah', nameAr: 'جدة', nameEn: 'Jeddah', phone: '+966126654433',
    addressAr: 'شارع الأمير سلطان، حي الروضة، جدة', workingHoursSummaryAr: 'السبت - الخميس: 10:00 ص - 11:00 م' },
  { id: 'branch-makkah', cityId: 'city-makkah', nameAr: 'مكة المكرمة', nameEn: 'Makkah', phone: '+966125543322',
    addressAr: 'شارع عبدالله بن العباس، حي الشوقية، مكة', workingHoursSummaryAr: 'الأحد - الجمعة: 1:00 م - 11:00 م' },
];

async function main(): Promise<void> {
  for (const { neighborhoods, ...city } of cities) {
    await prisma.city.upsert({ where: { id: city.id }, update: {}, create: city });
    for (const [i, nameAr] of neighborhoods.entries()) {
      await prisma.neighborhood.upsert({
        where: { cityId_nameAr: { cityId: city.id, nameAr } },
        update: {},
        create: { cityId: city.id, nameAr, sortOrder: i },
      });
    }
  }
  for (const branch of branches) {
    await prisma.branch.upsert({ where: { id: branch.id }, update: {}, create: branch });
  }

  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (email && password) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (!existing) {
      await prisma.user.create({
        data: { email, name: 'ليان السديري', role: 'ADMIN', passwordHash: await argon2.hash(password) },
      });
      console.log(`[seed] created admin ${email}`);
    }
  } else {
    console.log('[seed] SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; no admin created');
  }
  console.log(`[seed] cities=${await prisma.city.count()} branches=${await prisma.branch.count()} users=${await prisma.user.count()}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
