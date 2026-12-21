import pino from 'pino';

const pretty = process.env.NODE_ENV !== 'production';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { svc: 'jarvis', role: process.env.ROLE ?? 'all' },
  ...(pretty ? { transport: { target: 'pino-pretty', options: { colorize: true } } } : {}),
});

export const child = (name: string) => logger.child({ mod: name });
