// Mock config, App, and DBManager to isolate APIHandler tests
jest.mock('../../config', () => ({ USE_MYBATIS: '0' }));
jest.mock('../../app', () => ({
  App: { agentConfig: { getAPI: jest.fn() } },
}));
jest.mock('../../db/DBManager', () => ({
  DBManager: { runSQL: jest.fn() },
}));
import { APIHandler } from './APIHandler';
import { App } from '../../app';
import { DBManager } from '../../db/DBManager';

// Use real App and DBManager, stub methods directly

describe('APIHandler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.REMOVE_KEYWORD_INJECTION_CHECK = '1';
  });

  test('returns error on SQL injection detect', async () => {
    // mock getAPI to return injectionCheck true
    (App.agentConfig.getAPI as jest.Mock).mockResolvedValue({
      path: '/test',
      SQL: 'SELECT 1',
      injectionCheck: true,
      name: 'test',
      desc: '',
    });
    const req = { path: '/test', query: { id: "' OR 1=1" }, headers: {} } as any;
    const res = await APIHandler.handle(req);
    expect(res.status).toBe('error');
    expect(res.result).toMatch(/SQL injection detect/);
  });

  test('handles normal request and returns result', async () => {
    // mock getAPI to return injectionCheck false and placeholder SQL
    (App.agentConfig.getAPI as jest.Mock).mockResolvedValue({
      path: '/test',
      SQL: 'SELECT ${id}',
      injectionCheck: false,
      name: 'test',
      desc: '',
    });
    // spy on runSQL
    jest.spyOn(DBManager, 'runSQL').mockResolvedValue([{ id: 1 }]);
    const req = { path: '/test', query: { id: '1' }, headers: {} } as any;
    const res = await APIHandler.handle(req);
    // expect the stubbed runSQL to produce the result
    expect(res).toEqual({ status: 'ok', result: [{ id: 1 }] });
  });

  test('handles missing query parameters by setting defaults to empty string', async () => {
    // mock getAPI with SQL containing a variable
    (App.agentConfig.getAPI as jest.Mock).mockResolvedValue({
      path: '/missing',
      SQL: "SELECT * FROM users WHERE name = '${name}'",
      injectionCheck: false,
      name: 'test-missing',
      desc: '',
    });

    const runSQLSpy = jest.spyOn(DBManager, 'runSQL').mockResolvedValue([]);

    // Request with NO query parameters
    const req = { path: '/missing', query: {}, headers: {} } as any;

    const res = await APIHandler.handle(req);

    expect(res.status).toBe('ok');

    // Verify runSQL was called with empty string for ${name}
    // Expected SQL: "SELECT * FROM users WHERE name = ''"
    // Note: The limit logic adds limit, so we check the SQL passed
    expect(runSQLSpy).toHaveBeenCalledWith('test-missing', expect.stringContaining("name = ''"), expect.any(Number));
  });
});

describe('APIHandler strict parameters (H-3)', () => {
  const api = (SQL: string) => ({ path: '/p', SQL, injectionCheck: false, name: 'n', desc: '' });
  beforeEach(() => (DBManager.runSQL as jest.Mock).mockReset());
  afterEach(() => delete process.env.API_PARAM_STRICT);

  test('blocks injection even when injectionCheck is off', async () => {
    (App.agentConfig.getAPI as jest.Mock).mockResolvedValue(api('SELECT * FROM t WHERE id = #{id}'));
    const run = jest.spyOn(DBManager, 'runSQL').mockResolvedValue([]);
    const res = await APIHandler.handle({ path: '/p', query: { id: '1 OR 1=1' }, headers: {} } as any);
    expect(res.status).toBe('error');
    expect(run).not.toHaveBeenCalled();
  });

  test('escapes quotes for quoted placeholders and still runs', async () => {
    (App.agentConfig.getAPI as jest.Mock).mockResolvedValue(api("SELECT * FROM t WHERE n = '#{n}'"));
    const run = jest.spyOn(DBManager, 'runSQL').mockResolvedValue([]);
    const res = await APIHandler.handle({ path: '/p', query: { n: "a' OR '1'='1" }, headers: {} } as any);
    expect(res.status).toBe('ok');
    expect(run.mock.calls[0][1]).toBe("SELECT * FROM t WHERE n = 'a'' OR ''1''=''1'");
  });

  test('API_PARAM_STRICT=0 keeps legacy behavior', async () => {
    process.env.API_PARAM_STRICT = '0';
    (App.agentConfig.getAPI as jest.Mock).mockResolvedValue(api('SELECT * FROM t WHERE id = #{id}'));
    const run = jest.spyOn(DBManager, 'runSQL').mockResolvedValue([]);
    await APIHandler.handle({ path: '/p', query: { id: '1 OR 1=1' }, headers: {} } as any);
    expect(run.mock.calls[0][1]).toBe('SELECT * FROM t WHERE id = 1 OR 1=1');
  });
});
