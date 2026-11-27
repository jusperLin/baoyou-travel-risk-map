import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimsDatabaseConfig, resolveClaimsDataEnvironment, resolveClaimsMigrationTarget } from '../server/claims-database-config.js';

const base = {
  CLAIMS_DATA_ENVIRONMENT: 'test',
  CLAIMS_TEST_SQLSERVER_DATABASE: 'TRM_Claims_Test',
  CLAIMS_PRODUCTION_SQLSERVER_DATABASE: 'TRM_Claims_Production',
};

test('test environment uses a dedicated database and Windows authentication only for admin work', () => {
  assert.deepEqual(resolveClaimsDataEnvironment(base), { environment: 'test' });
  const admin = claimsDatabaseConfig('admin', base);
  assert.equal(admin.database, 'TRM_Claims_Test');
  assert.equal(admin.trustedConnection, true);
  const importer = claimsDatabaseConfig('importer', { ...base, CLAIMS_TEST_IMPORTER_PASSWORD: 'secret' });
  assert.equal(importer.database, 'TRM_Claims_Test');
  assert.equal(importer.user, 'claims_importer_user');
  assert.equal(importer.trustedConnection, false);
  const pilotApi = claimsDatabaseConfig('pilot_api', { ...base, CLAIMS_TEST_PILOT_API_PASSWORD: 'secret' });
  assert.equal(pilotApi.user, 'claims_pilot_api_user');
  assert.equal(pilotApi.trustedConnection, false);
  const customApi = claimsDatabaseConfig('api', { ...base, CLAIMS_TEST_API_USER: 'claims_readonly_login', CLAIMS_TEST_API_PASSWORD: 'secret' });
  assert.equal(customApi.user, 'claims_readonly_login');
});

test('test and production use separately named databases and migration targets are explicit', () => {
  assert.deepEqual(resolveClaimsMigrationTarget('test', base), { environment: 'test', database: 'TRM_Claims_Test' });
  assert.throws(() => resolveClaimsMigrationTarget('production', base), /拒绝迁移 production/);
  assert.throws(() => resolveClaimsMigrationTarget(undefined, base), /test\|production/);
  const production = { ...base, CLAIMS_DATA_ENVIRONMENT: 'production' };
  assert.equal(claimsDatabaseConfig('api', { ...production, CLAIMS_PRODUCTION_API_PASSWORD: 'secret' }).database, 'TRM_Claims_Production');
  assert.throws(() => claimsDatabaseConfig('admin', { ...base, CLAIMS_TEST_SQLSERVER_DATABASE: 'master' }), /TRM_Claims_Test/);
});

test('Vercel preview can select only test; production cannot use a local database', () => {
  assert.equal(claimsDatabaseConfig('api', { ...base, VERCEL: '1', VERCEL_ENV: 'preview',
    CLAIMS_TEST_API_PASSWORD: 'secret', CLAIMS_SQLSERVER_SERVER: 'claims-db.example.internal' }).database, 'TRM_Claims_Test');
  assert.throws(() => resolveClaimsDataEnvironment({ ...base, VERCEL: '1', VERCEL_ENV: 'production' }), /不得使用 SQL Server test/);
  assert.throws(() => claimsDatabaseConfig('api', { ...base, VERCEL: '1', VERCEL_ENV: 'preview', CLAIMS_TEST_API_PASSWORD: 'secret' }), /本机 SQL Server/);
});

test('SQL password authentication requires a role-scoped secret and keeps TLS enabled by default', () => {
  assert.throws(() => claimsDatabaseConfig('api', base), /CLAIMS_TEST_API_PASSWORD/);
  const config = claimsDatabaseConfig('api', { ...base, CLAIMS_TEST_API_PASSWORD: 'secret' });
  assert.equal(config.encrypt, false);
  assert.equal(config.trustServerCertificate, false);
  assert.equal(config.pool.max, 2);
  assert.equal(claimsDatabaseConfig('api', { ...base, CLAIMS_TEST_API_PASSWORD: 'secret', CLAIMS_SQLSERVER_SERVER: 'claims-db.example.internal' }).encrypt, true);
});
