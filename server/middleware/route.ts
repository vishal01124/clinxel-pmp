import type { Request, Response, NextFunction } from 'express';
import { withActor, withTransaction, getDb } from '../db/connection.js';

// Hosted reads reuse one actor-scoped transaction; mutations and their audit writes commit together. The JSON response is
// held until commit succeeds; failed mutations cannot be reported as successful.
export function route(handler: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' && process.env.PMP_MODE!=='edge-staging') { void withActor(req.authUser?.id || '', () => handler(req, res)).catch(next); return; }
    const original = res.json;
    let payload: unknown;
    let captured = false;
    res.json = function (body: unknown) { payload = body; captured = true; return res; } as typeof res.json;
    class RejectedMutation extends Error {}
    void withActor(req.authUser?.id || '', () => withTransaction(async () => {
      if(process.env.PMP_MODE==='edge-staging'&&req.method!=='GET'){
        // Every hosted mutation serializes against lock approval, so a clinical write
        // cannot cross the lock boundary. Management actions remain reviewable.
        const control=await getDb().prepare("SELECT status FROM management_records WHERE id='study-control' FOR UPDATE").get();
        if(!control) {res.status(503).json({error:'Study control migration required.'});throw new RejectedMutation();}
        if(['Locked','Closed'].includes(String(control.status)) && /^\/(participants|visits|followups|queries|safety|sdv|pi-sign|pi-reopen|sign|sites)(\/|$)/.test(req.path)){
          res.status(423).json({error:'Study data is locked or closed. Contact Data Management.'});throw new RejectedMutation();
        }
      }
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
