import { betterAuth } from 'better-auth';
import { createPool } from 'mysql2/promise';

const mysqlUrl = process.env.MYSQL_URL || process.env.DATABASE_URL;
if (!mysqlUrl) {
  throw new Error('MYSQL_URL or DATABASE_URL is required. Configure the MySQL connection in .env.');
}
if (!process.env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET.length < 32) {
  throw new Error('BETTER_AUTH_SECRET is required and must be at least 32 characters.');
}

const databaseUrl = new URL(mysqlUrl);
if (databaseUrl.protocol !== 'mysql:' || !databaseUrl.pathname.slice(1)) {
  throw new Error('MYSQL_URL must use mysql:// and include a database name.');
}

const vercelProductionUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : undefined;
const vercelDeploymentUrl = process.env.VERCEL_URL
  ? `https://${process.env.VERCEL_URL}`
  : undefined;
const vercelUrl = process.env.VERCEL_ENV === 'production'
  ? (vercelProductionUrl || vercelDeploymentUrl)
  : (vercelDeploymentUrl || vercelProductionUrl);
const baseURL = process.env.BETTER_AUTH_URL ||
  vercelUrl ||
  `http://localhost:${process.env.PORT || 3000}`;
const useMysqlTls = Boolean(process.env.VERCEL) || process.env.MYSQL_SSL === 'true';

export const pool = createPool({
  host: databaseUrl.hostname,
  port: Number(databaseUrl.port || 3306),
  user: decodeURIComponent(databaseUrl.username),
  password: decodeURIComponent(databaseUrl.password),
  database: decodeURIComponent(databaseUrl.pathname.slice(1)),
  ssl: useMysqlTls ? { rejectUnauthorized: true } : undefined,
  timezone: 'Z',
  connectionLimit: process.env.VERCEL ? 3 : 10,
});

export const auth = betterAuth({
  database: pool,
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL,
  trustedOrigins: [...new Set([
    process.env.BETTER_AUTH_URL,
    vercelProductionUrl,
    vercelDeploymentUrl,
    baseURL,
  ].filter(Boolean))],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    requireEmailVerification: false,
    autoSignIn: false,
  },
});
