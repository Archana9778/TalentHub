import dotenv from 'dotenv';
import path from 'path';

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';

const rawDbMode = (process.env.DB_MODE || '').toLowerCase();
const hasMysqlEnv = Boolean(process.env.DB_USER && process.env.DB_PASSWORD && process.env.DB_NAME);
const dbMode = rawDbMode === 'mysql' ? 'mysql' : (rawDbMode === 'json' ? 'json' : (hasMysqlEnv ? 'mysql' : 'json'));

if (!['mysql', 'json'].includes(dbMode)) {
  throw new Error(`[Startup:Config] Invalid DB_MODE "${dbMode}". Use "mysql" or "json".`);
}
if (dbMode === 'json' && !['development', 'test'].includes(nodeEnv)) {
  throw new Error('[Startup:Config] DB_MODE=json is only permitted in development or test environments.');
}
if (dbMode === 'mysql' && (!process.env.DB_USER || !process.env.DB_PASSWORD || !process.env.DB_NAME)) {
  const missing = [
    !process.env.DB_USER && 'DB_USER',
    !process.env.DB_PASSWORD && 'DB_PASSWORD',
    !process.env.DB_NAME && 'DB_NAME',
  ].filter(Boolean).join(', ');
  throw new Error(`[Startup:Config] Missing required MySQL environment variable(s): ${missing} when DB_MODE=mysql.`);
}

const jwtSecret = process.env.JWT_SECRET || (nodeEnv === 'development' || nodeEnv === 'test' ? 'talenthub-super-secret-azure-enterprise-key-2026-minimum-32-chars' : '');
if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error('[Startup:Config] JWT_SECRET must be set to a value of at least 32 characters.');
}

const rawCorsOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
const parsedCorsOrigin = rawCorsOrigin
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// Reject dangerous wildcard CORS when credentials/cookies are in use
const safeCorsOrigin = parsedCorsOrigin.includes('*')
  ? (nodeEnv === 'production'
      ? ['http://localhost:5173'] // Never allow wildcard in production
      : false) // Block or restrict in dev
  : parsedCorsOrigin;

const dbHost = process.env.DB_HOST || 'localhost';
const dbPort = parseInt(process.env.DB_PORT || '3306', 10);
const dbName = process.env.DB_NAME || 'talenthub';
const dbUser = process.env.DB_USER || 'talenthub_user';
const dbPassword = process.env.DB_PASSWORD || '';
const dbSsl = process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined;
const dbPoolMin = parseInt(process.env.DB_POOL_MIN || '2', 10);
const dbPoolMax = parseInt(process.env.DB_CONNECTION_LIMIT || process.env.DB_POOL_MAX || '10', 10);

export const config = {
  port: parseInt(String(process.env.PORT || '5000'), 10),
  nodeEnv,
  dbMode,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  dataDir: path.resolve(process.env.DATA_DIR || path.join(__dirname, '../../data')),
  uploadDir: path.resolve(__dirname, '../../uploads/resumes'),
  corsOrigin: safeCorsOrigin,
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, ''),
  authCookieName: 'talenthub_token',
  passwordResetExpiresMinutes: parseInt(process.env.PASSWORD_RESET_EXPIRES_MINUTES || '15', 10),

  // SMTP Email Configuration for password reset, OTP verification, and job alerts
  email: {
    host: process.env.SMTP_HOST || '',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    user: process.env.SMTP_USER || '',
    password: process.env.SMTP_PASS || '',
    from:
      process.env.SMTP_FROM ||
      (process.env.SMTP_FROM_EMAIL
        ? `${process.env.SMTP_FROM_NAME || 'TalentHub'} <${process.env.SMTP_FROM_EMAIL}>`
        : 'TalentHub Security <no-reply@talenthub.com>'),
    fromName: process.env.SMTP_FROM_NAME || 'TalentHub',
    fromEmail: process.env.SMTP_FROM_EMAIL || 'no-reply@talenthub.com',
    secure: process.env.SMTP_SECURE === 'true',
  },

  // Knex / Query builder configuration
  database: {
    driver: process.env.DB_DRIVER || (dbMode === 'json' ? 'json' : 'mysql2'),
    host: dbHost,
    port: dbPort,
    name: dbName,
    user: dbUser,
    password: dbPassword,
    ssl: dbSsl,
    pool: {
      min: dbPoolMin,
      max: dbPoolMax,
    },
  },

  // MySQL 8.0 connection pool configuration
  db: {
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    database: dbName,
    connectionLimit: dbPoolMax,
    ssl: dbSsl,
  },

  // Azure Blob Storage / Azurite configuration
  storage: {
    /** 'azurite' (local emulator) or 'azure' (production DefaultAzureCredential) */
    provider: (process.env.STORAGE_PROVIDER || 'azurite') as 'azurite' | 'azure',
    /** Azurite / local dev connection string (falls back to well-known Azurite default when azurite provider is active) */
    connectionString:
      process.env.AZURE_STORAGE_CONNECTION_STRING ||
      ((process.env.STORAGE_PROVIDER || 'azurite') === 'azurite'
        ? 'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;'
        : ''),
    /** Azure production account name (used with DefaultAzureCredential) */
    accountName: process.env.AZURE_STORAGE_ACCOUNT_NAME || 'devstoreaccount1',
    /** Private container name for resumes */
    containerName: process.env.AZURE_STORAGE_CONTAINER_NAME || 'talenthub-resumes',
    /** Dedicated private container name for company logos */
    logoContainerName: process.env.AZURE_STORAGE_LOGO_CONTAINER_NAME || 'talenthub-company-logos',
    /** Maximum resume file size in bytes (default 5 MB) */
    maxResumeSizeBytes: parseInt(process.env.RESUME_MAX_FILE_SIZE_MB || process.env.MAX_RESUME_SIZE_MB || '5', 10) * 1024 * 1024,
    /** Maximum logo file size in bytes (default 5 MB) */
    maxLogoSizeBytes: parseInt(process.env.LOGO_MAX_FILE_SIZE_MB || '5', 10) * 1024 * 1024,
    /** Short-lived SAS URL expiry in minutes (default 5 min) */
    sasExpiryMinutes: parseInt(process.env.RESUME_SAS_EXPIRY_MINUTES || process.env.AZURE_STORAGE_SAS_EXPIRY_MINUTES || '5', 10),
  },

  // Azure AI Document Intelligence configuration
  azureDocumentIntelligence: {
    endpoint: (process.env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT || '').replace(/\/$/, ''),
    apiKey: process.env.AZURE_DOCUMENT_INTELLIGENCE_KEY || '',
    modelId: process.env.AZURE_DOCUMENT_INTELLIGENCE_MODEL || 'prebuilt-layout',
  },
};
