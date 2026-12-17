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
