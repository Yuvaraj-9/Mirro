import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

export const config = {
  PORT: Number(process.env.AI_WORKER_PORT || 4001),
  REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',
  CORE_API_URL: (
    process.env.CORE_API_URL || 'http://localhost:8080'
  ).replace(/\/+$/, ''),
  SYNC_SERVER_INTERNAL_URL: (
    process.env.SYNC_SERVER_INTERNAL_URL || 'http://localhost:4000'
  ).replace(/\/+$/, ''),
  INTERNAL_API_SECRET:
    process.env.INTERNAL_API_SECRET || 'mirro-internal-service-secret-2026',
  GEMINI_API_KEY: (process.env.GEMINI_API_KEY || '').trim(),
  GEMINI_MODEL: (process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim(),
} as const;
