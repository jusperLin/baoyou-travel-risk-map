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

test('SQL usernames can be configured per environment and role without changing defaults', () => {
  const environment = { ...base, CLAIMS_TEST_API_USER: 'test_api', CLAIMS_TEST_API_PASSWORD: 'test-secret',
    CLAIMS_TEST_PILOT_API_USER: 'test_preview', CLAIMS_TEST_PILOT_API_PASSWORD: 'preview-secret',
    CLAIMS_PRODUCTION_API_USER: 'production_api', CLAIMS_PRODUCTION_API_PASSWORD: 'production-secret' };
  assert.equal(claimsDatabaseConfig('api', environment).user, 'test_api');
  assert.equal(claimsDatabaseConfig('pilot_api', environment).user, 'test_preview');
  assert.equal(claimsDatabaseConfig('api', { ...environment, CLAIMS_DATA_ENVIRONMENT: 'production' }).user, 'production_api');
  assert.equal(claimsDatabaseConfig('importer', { ...environment, CLAIMS_TEST_IMPORTER_PASSWORD: 'secret' }).user, 'claims_importer_user');
  assert.equal(claimsDatabaseConfig('api', { ...environment, CLAIMS_TEST_API_USER: '  ' }).user, 'claims_api_user');
});

test('custom SQL admin username is used only with explicit password authentication', () => {
  const environment = { ...base, CLAIMS_TEST_ADMIN_USER: 'migration_account', CLAIMS_TEST_ADMIN_PASSWORD: 'admin-secret' };
  assert.equal(claimsDatabaseConfig('admin', environment).user, undefined);
  const admin = claimsDatabaseConfig('admin', { ...environment, CLAIMS_SQLSERVER_ADMIN_TRUSTED: 'false' });
  assert.equal(admin.user, 'migration_account');
  assert.equal(admin.password, 'admin-secret');
  assert.equal(admin.trustedConnection, false);
  assert.throws(() => claimsDatabaseConfig('api', { ...base, CLAIMS_TEST_API_USER: 'test_api' }), /CLAIMS_TEST_API_PASSWORD/);
});

test('production consular sync may use only explicitly enabled Windows integrated auth', () => {
  const production = { ...base, CLAIMS_DATA_ENVIRONMENT: 'production', CLAIMS_PRODUCTION_CONSULAR_SYNC_TRUSTED: 'true' };
  const config = claimsDatabaseConfig('consular_sync', production);
  assert.equal(config.database, 'TRM_Claims_Production');
  assert.equal(config.trustedConnection, true);
  assert.throws(() => claimsDatabaseConfig('consular_sync', { ...production, VERCEL: '1', VERCEL_ENV: 'production' }), /Vercel 部署不得使用本机 SQL Server 或 Windows 集成认证/);
  assert.equal(claimsDatabaseConfig('consular_sync', { ...base, CLAIMS_TEST_CONSULAR_SYNC_PASSWORD: 'secret' }).trustedConnection, false);
});
