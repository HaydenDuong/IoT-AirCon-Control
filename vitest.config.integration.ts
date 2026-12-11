import { config } from 'dotenv';
import { defineConfig } from 'vitest/config';

// Flow: dotenv reads .env.test, then:
// → đưa các giá trị vào process.env
config({ path: '.env.test', override: true });

// → code lấy DATABASE_URL từ process.env
// process.env == environment variables - storing object of Node
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl || new URL(databaseUrl).pathname !== '/aircon_test') {
  throw new Error('Integration tests must use aircon_test.');
}

export default defineConfig({
  test: {
    globals: true,

    // Run integration tests within the selected folder
    include: ['test/integration/**/*.test.ts'],

    // Run test files sequentially, avoid these files handling the same data at the same time.
    fileParallelism: false,

    // Pass in databaseUrl into test environment
    // This is a configuration object, not helper function `env` of Prisma
    env: {
      DATABASE_URL: databaseUrl,
    },
  },
});
