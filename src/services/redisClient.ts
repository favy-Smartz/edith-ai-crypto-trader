import Redis from 'ioredis';

let redisClient: Redis | null = null;
let redisError: string | null = null;

function getRedisClient(): Redis | null {
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    return null;
  }

  if (!redisClient) {
    redisClient = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 3000,
    });
    redisClient.on('error', (err) => {
      redisError = err.message;
    });
    redisClient.on('ready', () => {
      redisError = null;
    });
  }
  return redisClient;
}

export async function checkRedisHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  latencyMs: number | null;
  error: string | null;
}> {
  const client = getRedisClient();
  if (!client) {
    return {
      configured: false,
      connected: false,
      latencyMs: null,
      error: 'REDIS_URL is not configured.',
    };
  }

  const start = Date.now();
  try {
    await client.ping();
    return {
      configured: true,
      connected: true,
      latencyMs: Date.now() - start,
      error: null,
    };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      latencyMs: null,
      error: error instanceof Error ? error.message : redisError || 'Redis ping failed',
    };
  }
}

export async function cacheSet(
  key: string,
  value: unknown,
  ttlSeconds = 30
): Promise<boolean> {
  const client = getRedisClient();
  if (!client) return false;
  try {
    await client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    return true;
  } catch {
    return false;
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const client = getRedisClient();
  if (!client) return null;
  try {
    const raw = await client.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function enqueueTradingJob(
  queueName: string,
  payload: Record<string, unknown>
): Promise<boolean> {
  const client = getRedisClient();
  if (!client) return false;
  try {
    await client.rpush(queueName, JSON.stringify({ ...payload, queuedAt: new Date().toISOString() }));
    return true;
  } catch {
    return false;
  }
}
