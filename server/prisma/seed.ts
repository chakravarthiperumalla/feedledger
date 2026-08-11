import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Product information only -- no price. A sale rate is agreed per customer per
 * transaction and is typed in on the day sheet; seeding one here would be exactly the
 * default price the feed master is not allowed to hold.
 */
const PRODUCTS = [
  { company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, unit: 'BAG', productCode: 'CP-GRW-3' },
  { company: 'CP', name: 'Starter', size: '2mm', bagWeightKg: 25, unit: 'BAG', productCode: 'CP-STR-2' },
  { company: 'Godrej', name: 'Grower', size: '3mm', bagWeightKg: 40, unit: 'BAG', productCode: 'GJ-GRW-3' },
  { company: 'Avanti', name: 'Finisher', size: '4mm', bagWeightKg: 40, unit: 'BAG', productCode: 'AV-FIN-4' },
];

const SETTINGS = [
  { key: 'shopName', value: 'Feed Ledger' },
  { key: 'language', value: 'te' },
  { key: 'theme', value: 'light' },
  { key: 'fontScale', value: '1' },
  { key: 'backupDir', value: '' },
];

async function main() {
  for (const p of PRODUCTS) {
    await prisma.feedProduct.upsert({
      where: { company_name_size: { company: p.company, name: p.name, size: p.size } },
      update: {},
      create: p,
    });
  }
  for (const s of SETTINGS) {
    await prisma.setting.upsert({ where: { key: s.key }, update: {}, create: s });
  }
  console.log('Seeded products and settings.');
}

main().finally(() => prisma.$disconnect());
