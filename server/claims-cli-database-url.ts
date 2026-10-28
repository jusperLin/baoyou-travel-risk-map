export type ClaimsCliRole = 'admin' | 'importer' | 'reviewer' | 'releaser';

const variables: Record<ClaimsCliRole, string> = {
  admin: 'CLAIMS_ADMIN_DATABASE_URL',
  importer: 'CLAIMS_IMPORT_DATABASE_URL',
  reviewer: 'CLAIMS_REVIEW_DATABASE_URL',
  releaser: 'CLAIMS_RELEASE_DATABASE_URL',
};

export function claimsCliDatabaseUrl(role: ClaimsCliRole): string {
  const production = process.env.NODE_ENV === 'production' || process.env.APP_MODE === 'commercial';
  const url = process.env[variables[role]] || (production ? '' : process.env.DATABASE_URL || '');
  if (!url) throw new Error(`缺少 ${variables[role]}；生产批次操作必须使用独立数据库角色。`);
  return url;
}
