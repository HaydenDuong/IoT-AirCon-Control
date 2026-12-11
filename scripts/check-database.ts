import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

// Flow: .env → PostgreSQL adapter → Prisma Client → query → close connection
// TypeScript → Prisma Client → query → table

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required');
}

// PrismaPg: uses connectionString to connect Prisma Client with PostgreSQL driver 
const adapter = new PrismaPg({ connectionString });

// PrismaClient: provides API of the generated model in `schema.prism`
const prisma = new PrismaClient({ adapter });

try {
  
  // prisma.processedEvent - Provided API (by Prisma) for model `ProcessedEvent`
  // .count() - request database for counting number of rows in `processed_event` table
  const eventCount = await prisma.processedEvent.count();
  console.log('Processed event count:', eventCount);

} finally {

  await prisma.$disconnect();

}

// Run this script with: npx tsx scripts/check-database.ts
// To run that command: must install with `npm install --save-dev --save-exact tsx`
// Where:
// `--save-dev` = save into `devDependencies` [This is script-running tool when developing; NestJS production run built code]
// `--save-exact` = write exact version within `package.json`, and not including any ^ or ~.