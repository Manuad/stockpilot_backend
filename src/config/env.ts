const requireEnv = (key: string): string => {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
};

export const env = {
  nodeEnv: process.env['NODE_ENV'] ?? 'development',
  port: parseInt(process.env['PORT'] ?? '3000', 10),
  databaseUrl: requireEnv('DATABASE_URL'),
  databaseUrlTest: process.env['DATABASE_URL_TEST'],
  redisUrl: process.env['REDIS_URL'] ?? 'redis://localhost:6379',
  jwtSecret: requireEnv('JWT_SECRET'),
  jwtExpiresIn: process.env['JWT_EXPIRES_IN'] ?? '1h',
  smtpEncryptionKey: requireEnv('SMTP_ENCRYPTION_KEY'),
  backendBaseUrl: requireEnv('BACKEND_BASE_URL'),
} as const;
