import { z } from 'zod';

const SENSITIVE_KEYS = new Set([
  'jwtAccessSecret',
  'jwtRefreshSecret',
  'anthropicApiKey',
  'openaiApiKey',
  'dbPassword',
  'redisPassword',
]);

const nodeEnvSchema = z.enum(['development', 'test', 'staging', 'production']).default('development');

const configSchema = z.object({
  nodeEnv: nodeEnvSchema,
  port: z.coerce.number().int().positive().default(3000),
  appVersion: z.string().default('dev'),

  // Database
  databaseUrl: z.string().url().optional(),
  dbHost: z.string().default('localhost'),
  dbPort: z.coerce.number().int().positive().default(5432),
  dbName: z.string().default('thoughtflow_dev'),
  dbUser: z.string().default('thoughtflow'),
  dbPassword: z.string().default(''),
  dbSsl: z.coerce.boolean().default(false),
  dbPoolMax: z.coerce.number().int().positive().default(10),

  // Redis
  redisUrl: z.string().optional(),
  redisPassword: z.string().optional(),

  // Auth
  jwtAccessSecret: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  jwtRefreshSecret: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),

  // AI
  anthropicApiKey: z.string().optional(),
  openaiApiKey: z.string().optional(),
  claudeApiUrl: z.string().url().optional(),
  whisperApiUrl: z.string().url().optional(),

  // Storage
  awsRegion: z.string().default('us-east-1'),
  awsAccessKeyId: z.string().optional(),
  awsSecretAccessKey: z.string().optional(),
  s3Bucket: z.string().optional(),

  // Logging
  logLevel: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),

  // CORS
  corsOrigin: z.string().default('*'),
});

type Config = z.infer<typeof configSchema>;

function loadConfig(): Readonly<Config> {
  const raw = {
    nodeEnv: process.env.NODE_ENV,
    port: process.env.PORT,
    appVersion: process.env.APP_VERSION,

    databaseUrl: process.env.DATABASE_URL,
    dbHost: process.env.DB_HOST,
    dbPort: process.env.DB_PORT,
    dbName: process.env.DB_NAME,
    dbUser: process.env.DB_USER,
    dbPassword: process.env.DB_PASSWORD,
    dbSsl: process.env.DB_SSL,
    dbPoolMax: process.env.DB_POOL_MAX,

    redisUrl: process.env.REDIS_URL,
    redisPassword: process.env.REDIS_PASSWORD,

    jwtAccessSecret:
      process.env.JWT_ACCESS_SECRET ??
      (process.env.NODE_ENV === 'production'
        ? undefined
        : 'dev-only-access-secret-do-not-use-in-production'),
    jwtRefreshSecret:
      process.env.JWT_REFRESH_SECRET ??
      (process.env.NODE_ENV === 'production'
        ? undefined
        : 'dev-only-refresh-secret-do-not-use-in-production'),

    anthropicApiKey: process.env.ANTHROPIC_API_KEY,
    openaiApiKey: process.env.OPENAI_API_KEY,
    claudeApiUrl: process.env.CLAUDE_API_URL,
    whisperApiUrl: process.env.WHISPER_API_URL,

    awsRegion: process.env.AWS_REGION,
    awsAccessKeyId: process.env.AWS_ACCESS_KEY_ID,
    awsSecretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    s3Bucket: process.env.S3_BUCKET,

    logLevel: process.env.LOG_LEVEL,
    corsOrigin: process.env.CORS_ORIGIN,
  };

  const result = configSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Configuration validation failed — server cannot start:\n${issues}`);
  }

  return Object.freeze(result.data);
}

function maskConfig(cfg: Config): Record<string, unknown> {
  const masked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(cfg)) {
    masked[key] = SENSITIVE_KEYS.has(key) && value ? '***' : value;
  }
  return masked;
}

export type { Config };
export { maskConfig };

export const config = loadConfig();
