import type { Request, Response, NextFunction } from 'express';
import { withActor, withTransaction } from '../db/connection.js';

// All mutations and their audit writes commit together. The JSON response is
// held until commit succeeds; failed mutations cannot be reported as successful.
export function route(handler: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET') { void withActor(req.authUser?.id || '', () => handler(req, res)).catch(next); return; }
    const original = res.json;
    let payload: unknown;
    let captured = false;
    res.json = function (body: unknown) { payload = body; captured = true; return res; } as typeof res.json;
    class RejectedMutation extends Error {}
    void withActor(req.authUser?.id || '', () => withTransaction(async () => {
      await handler(req, res);
      if (!captured || res.statusCode >= 400) throw new RejectedMutation();
    })).then(() => {
      res.json = original;
      if (captured) res.json(payload);
    }).catch(error => {
      res.json = original;
      if (error instanceof RejectedMutation && captured) res.json(payload);
      else next(error);
    });
  };
}
