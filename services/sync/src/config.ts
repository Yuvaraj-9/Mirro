import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { v4 as uuidv4 } from 'uuid';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const resolvedJwtSecret = (
  process.env.JWT_SECRET ||
  'mirro-dev-super-secret-hs256-signing-key-2026-min-32-chars'
).trim();

if (Buffer.byteLength(resolvedJwtSecret, 'utf8') < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters long for HS256');
}

export const config = {
  PORT: Number(process.env.PORT || process.env.SYNC_PORT || 4000),
  DATABASE_URL:
    process.env.DATABASE_URL ||
    `postgresql://${process.env.POSTGRES_USER || 'mirro'}:${process.env.POSTGRES_PASSWORD || 'mirro_secret'}@${process.env.POSTGRES_HOST || 'localhost'}:${process.env.POSTGRES_PORT || '5432'}/${process.env.POSTGRES_DB || 'mirro'}`,
  REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',
  JWT_SECRET: resolvedJwtSecret,
  INTERNAL_API_SECRET: (
    process.env.INTERNAL_API_SECRET || 'mirro-internal-service-secret-2026'
  ).trim(),
  CORE_API_URL: (process.env.CORE_API_URL || 'http://localhost:8080').replace(
    /\/+$/,
    ''
  ),
  COMPACTION_THRESHOLD: Number(process.env.COMPACTION_THRESHOLD || 50),
  IDLE_EVICTION_MS: Number(process.env.IDLE_EVICTION_MS || 30000),
  INSTANCE_ID: process.env.INSTANCE_ID || uuidv4(),
} as const;
