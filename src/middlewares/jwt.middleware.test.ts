import type { Request, Response } from 'express';

function mockRes() {
  const res: any = { statusCode: 0, body: '' };
  res.writeHead = (c: number) => {
    res.statusCode = c;
  };
  res.end = (b: string) => {
    res.body = b;
  };
  return res as Response & { statusCode: number; body: string };
}

describe('jwtMiddleware without public key', () => {
  test('rejects every request (fail-closed) when the public key cannot be read', () => {
    jest.resetModules();
    jest.doMock('../config', () => ({ JWT_PUBLIC_KEY_PATH: '/nonexistent/key.pub', SECRET_KEY: 'x' }));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { jwtMiddleware } = require('./jwt.middleware');
    const next = jest.fn();
    const res = mockRes();
    jwtMiddleware({ headers: {} } as Request, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);

    const res2 = mockRes();
    jwtMiddleware({ headers: { authorization: 'anything' } } as unknown as Request, res2, next);
    expect(next).not.toHaveBeenCalled();
    expect(res2.statusCode).toBe(503);
  });
});

describe('jwtMiddleware with keys', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const crypto = require('crypto');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const os = require('os');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const jwt = require('jsonwebtoken');
  const pair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jwt-test-'));
  const pubPath = path.join(dir, 'pub.pem');
  fs.writeFileSync(pubPath, pair.publicKey);

  const load = () => {
    jest.resetModules();
    jest.doMock('../config', () => ({ JWT_PUBLIC_KEY_PATH: pubPath, SECRET_KEY: 'sk' }));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('./jwt.middleware').jwtMiddleware;
  };
  const call = (mw: any, token: string | undefined, p: string) =>
    new Promise<{ status: number; next: boolean }>(resolve => {
      const res: any = {
        writeHead: (c: number) => (res.s = c),
        end: () => resolve({ status: res.s, next: false }),
      };
      mw({ headers: token ? { authorization: token } : {}, path: p } as any, res, () => resolve({ status: 200, next: true }));
    });

  test('legacy token (no exp, no scope) keeps full access', async () => {
    const mw = load();
    const t = jwt.sign({ id: 'sk' }, pair.privateKey, { algorithm: 'RS256' });
    expect((await call(mw, t, '/manage/db/list')).next).toBe(true);
    expect((await call(mw, 'JWT ' + t, '/api/x')).next).toBe(true);
  });

  test('api-scope token only reaches /api', async () => {
    const mw = load();
    const t = jwt.sign({ id: 'sk', scope: 'api' }, pair.privateKey, { algorithm: 'RS256' });
    expect((await call(mw, t, '/api/x')).next).toBe(true);
    expect((await call(mw, t, '/manage/db/list')).status).toBe(403);
  });

  test('rejects expired token, wrong id, wrong algorithm and no header', async () => {
    const mw = load();
    const expired = jwt.sign({ id: 'sk', exp: Math.floor(Date.now() / 1000) - 10 }, pair.privateKey, { algorithm: 'RS256' });
    expect((await call(mw, expired, '/api/x')).status).toBe(401);
    const wrongId = jwt.sign({ id: 'other' }, pair.privateKey, { algorithm: 'RS256' });
    expect((await call(mw, wrongId, '/api/x')).status).toBe(401);
    const hs = jwt.sign({ id: 'sk' }, pair.publicKey, { algorithm: 'HS256' });
    expect((await call(mw, hs, '/api/x')).status).toBe(401);
    expect((await call(mw, undefined, '/api/x')).status).toBe(401);
  });
});
