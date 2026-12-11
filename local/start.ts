/**
 * Runs Basket fully offline: a local stand-in for Supabase plus the normal app server.
 *   npm run local        → http://localhost:3000
 *   npm run local:reset  → same, but wipes local data back to the seed first
 * No Supabase project or .env file needed. Any real keys in .env are ignored in this mode.
 */
import fs from 'node:fs';
import path from 'node:path';
import { startMockSupabase, ANON_KEY, SERVICE_KEY } from './mock-supabase.mjs';

const mockPort = Number(process.env.MOCK_SUPABASE_PORT || 54321);
const mockUrl = `http://127.0.0.1:${mockPort}`;

if (process.argv.includes('--reset')) {
  fs.rmSync(path.join(import.meta.dirname, '.data'), { recursive: true, force: true });
  console.log('Local data reset to the seed.');
}

// Set before the server loads, so they win over anything in .env.
Object.assign(process.env, {
  VITE_SUPABASE_URL: mockUrl,
  VITE_SUPABASE_ANON_KEY: ANON_KEY,
  SUPABASE_URL: mockUrl,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  ENABLE_DEMO_ACCOUNTS: 'true',
  DEMO_ACCOUNT_PASSWORD: 'demo1234',
  APP_URL: `http://localhost:${process.env.PORT || 3000}`,
});

const { fresh } = await startMockSupabase(mockPort);
console.log(`Local database ready${fresh ? ' (created from seed)' : ''}: local/.data/db.json`);
console.log('Test accounts (password demo1234): customer@basket.ca · vendor@basket.ca · staff@basket.ca · newvendor@basket.ca');

await import('../server.ts');
