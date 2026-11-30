import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  claimsSqlServerConnectionMode,
  claimsSqlServerEndpoint,
} from '../server/sqlserver-claims-db.js';

test('SQL login uses tedious while Windows integrated admin keeps msnodesqlv8', () => {
  assert.equal(claimsSqlServerConnectionMode(false), 'tedious');
  assert.equal(claimsSqlServerConnectionMode(true), 'msnodesqlv8');
});

test('tedious endpoint parsing accepts the configured TCP host and port', () => {
  assert.deepEqual(claimsSqlServerEndpoint('tcp:sqlservertest-local.51baoy.com,1433'), {
    server: 'sqlservertest-local.51baoy.com',
    port: 1433,
  });
  assert.deepEqual(claimsSqlServerEndpoint('claims-db.example.internal'), {
    server: 'claims-db.example.internal',
    port: 1433,
  });
  assert.deepEqual(claimsSqlServerEndpoint('tcp:claims-db.example.internal'), {
    server: 'claims-db.example.internal',
    port: 1433,
  });
  assert.throws(() => claimsSqlServerEndpoint('tcp:claims-db.example.internal,invalid'), /端口/);
});
