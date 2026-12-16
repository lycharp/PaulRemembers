/**
 * The database version in supabase/setup.sql must match SETUP_VERSION in
 * src/cloud/admin.ts, and a pull request that changes setup.sql must raise it
 * (so the Admin page can tell when setup.sql needs running again).
 * Run: npx tsx scripts/setup-version-test.ts
 */
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const versionIn = (sql: string) => Number(sql.match(/values \('setup_version', '(\d+)'\)/)?.[1] ?? 0);
const sql = readFileSync('supabase/setup.sql', 'utf8');
const admin = readFileSync('src/cloud/admin.ts', 'utf8');
const sqlVersion = versionIn(sql);
const appVersion = Number(admin.match(/export const SETUP_VERSION = (\d+);/)?.[1] ?? -1);
assert.ok(sqlVersion > 0, 'setup.sql writes its version at the end');
assert.equal(appVersion, sqlVersion, 'SETUP_VERSION in src/cloud/admin.ts matches the version at the end of setup.sql');
// The version must be the very last thing setup.sql writes.
assert.ok(sql.lastIndexOf("'setup_version'") > sql.lastIndexOf('create table'), 'the version is written after every table');

// Compared with main (when git has it): a changed setup.sql needs a higher number.
let mainSql: string | null = null;
try {
  mainSql = execSync('git show origin/main:supabase/setup.sql', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 });
} catch { /* no git history here: skip this part */ }
if (mainSql !== null && mainSql !== sql) {
  const before = versionIn(mainSql);
  assert.ok(sqlVersion > before, `setup.sql changed, so its version must go up (main has ${before}, this has ${sqlVersion})`);
}
console.log('setup version test passed');
