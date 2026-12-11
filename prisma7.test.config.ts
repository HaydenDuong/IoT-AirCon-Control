import { config } from 'dotenv';
import { defineConfig, env } from 'prisma/config';

// path = requires read .env.test
// override: true = value stated within this file will substituate the same variable name inherited from terminal
config({ path: '.env.test', override: true });

// env(...) is a Prisma helper function uses for reading environment variables
const databaseUrl = env('DATABASE_URL');

// Stop if URL not choosing aircon_test - this is for avoid using wrong database
// We still using the same schema and migrations - but not the database
if (new URL(databaseUrl).pathname !== '/aircon_test') {
  throw new Error('Test config must use the aircon_test database');
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: databaseUrl,
  },
});
