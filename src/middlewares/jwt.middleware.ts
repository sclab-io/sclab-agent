import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import { JWT_PUBLIC_KEY_PATH, SECRET_KEY } from '../config';

let pubKey: Buffer | undefined;
try {
  pubKey = fs.readFileSync(JWT_PUBLIC_KEY_PATH!);
} catch (e) {
  console.error('JWT public key could not be loaded. All requests will be rejected.');
  console.error('JWT_PUBLIC_KEY_PATH : ' + JWT_PUBLIC_KEY_PATH);
}

export const jwtMiddleware = (req: Request, res: Response, next: NextFunction) => {
  if (!pubKey) {
    // 공개키가 없으면 인증을 할 수 없으므로 모든 요청을 거부한다(fail-closed).
    res.writeHead(503, {
      'Content-Type': 'application/json',
    });
    res.end(JSON.stringify({ message: 'Authentication is not configured on this agent.' }));
    return;
  }
  if (req.headers && req.headers.authorization) {
    let key: string = req.headers.authorization;
    if (key.startsWith('JWT ')) {
      key = key.replace('JWT ', '');
    }
    jwt.verify(key, pubKey, { algorithms: ['RS256'] }, function (err, decode: any) {
      if (err !== null || !decode || decode.id !== SECRET_KEY) {
        res.writeHead(401, {
          'Content-Type': 'application/json',
        });
        res.end(
          JSON.stringify({
            message: 'The JWT token value is malformed. Please check the JWT token value.',
          }),
        );
      } else if (decode.scope === 'api' && !req.path.startsWith('/api')) {
        // scope 가 api 인 토큰은 데이터 조회 경로만 쓸 수 있다. scope 없는 기존 토큰은 종전과 같이 전체 권한.
        res.writeHead(403, {
          'Content-Type': 'application/json',
        });
        res.end(JSON.stringify({ message: 'This token is not allowed for this path.' }));
      } else {
        next();
      }
    });
  } else {
    res.writeHead(401, {
      'Content-Type': 'application/json',
    });
    res.end(
      JSON.stringify({
        message: 'authorization header is empty',
      }),
    );
  }
};
