import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../src/client';
import { DatabaseService } from '../src/services/database.service';

const { logger } = vi.hoisted(() => ({
  logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@vaidya/logging', () => ({ getLogger: () => logger }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('database connection logging', () => {
  it('reports a slow health check without SQL or credentials', async () => {
    const execute = vi.fn().mockResolvedValue([]);
    vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(1_500);
    await new DatabaseService({ execute } as unknown as Database).checkConnection();
    expect(logger.warn).toHaveBeenCalledWith('Database connection check was slow', {
      event: 'database.connection_check',
      db_system: 'postgresql',
      execution_time: 1_500,
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('reports a failed health check and preserves its original rejection', async () => {
    const error = new Error('Connection terminated');
    const execute = vi.fn().mockRejectedValue(error);
    vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(100);
    await expect(
      new DatabaseService({ execute } as unknown as Database).checkConnection(),
    ).rejects.toBe(error);
    expect(logger.error).toHaveBeenCalledWith('Database connection check failed', {
      event: 'database.connection_check_failed',
      db_system: 'postgresql',
      execution_time: 100,
      error,
    });
  });
});
