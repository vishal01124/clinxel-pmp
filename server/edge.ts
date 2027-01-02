// Supabase Edge-only entry, bundled by CI. Local Node demo remains unchanged.
import { Buffer } from 'node:buffer';
import express from 'express';
import {demoOwnerRouter,demoPublicRouter} from './routes/demo.js';
import {platformRouter} from './routes/platform.js';
import { apiRouter } from './routes/api.js';
import { CLINXEL_PROJECT_REF, getDb, initializeDatabase } from './db/connection.js';

const origin = 'https://vishal01124.github.io';
export function createEdgeApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Vary', 'Origin');
    if (req.headers.origin && req.headers.origin !== origin) {
      res.status(403).json({error:'Origin not permitted'}); return;
    }
    if (req.headers.origin === origin) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'authorization, content-type, apikey');
      res.set('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') { res.status(204).end(); return; }
    // The Edge gateway passes the function-name prefix; support local smoke tests too.
    req.url = req.url.replace(/^\/(?:functions\/v1\/)?clinxel-api(?=\/|$)/, '') || '/';
    next();
  });
  app.get('/health', async (_req, res) => {
    try {
      const health=await getDb().prepare('SELECT (SELECT count(*)::integer FROM study_config) AS n, clinxel_pmp.clinxel_workspace_version() AS version, clinxel_pmp.clinxel_management_version() AS management, clinxel_pmp.clinxel_enterprise_version() AS enterprise, clinxel_platform.platform_version() AS platform, clinxel_platform.commercial_version() AS commercial, clinxel_demo.demo_version() AS demo').get();
      if(health?.version!==1||health?.management!==4||health?.enterprise!==2||health?.platform!==1||health?.commercial!==1||health?.demo!==1)throw new Error('Workspace migration required');
      res.json({status:'ok', mode:'staging-only', project:CLINXEL_PROJECT_REF, workspaceAccessVersion:1, clinicalWorkflowVersion:14, managementWorkflowVersion:4, performanceVersion:1, dashboardDrilldownVersion:1, smartCrfVersion:2, portalWorkflowVersion:3, enterpriseVersion:2,platformVersion:1, platformWorklistVersion:1,platformClinicalVersion:4,platformCommercialVersion:1,platformFinanceVersion:2,demoEdcVersion:1});
    } catch { res.status(503).json({status:'unavailable'}); }
  });
  app.get('/config', (_req,res) => {
    const key = process.env.SUPABASE_ANON_KEY || process.env.CLINXEL_PUBLISHABLE_KEY;
    let publicKey = Boolean(key?.startsWith('sb_publishable_'));
    if (key && !publicKey) {
      try { publicKey = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon'; }
      catch { publicKey = false; }
    }
    if (!key || !publicKey) { res.status(503).json({error:'Public auth configuration unavailable'}); return; }
    res.json({projectUrl: 'https://' + CLINXEL_PROJECT_REF + '.supabase.co', publishableKey:key,
      operatorConfigured: Boolean(process.env.CLINXEL_STAGING_OPERATOR_ID), mode:'staging-only'});
  });
  app.use(express.json({limit:'512kb'}));
  app.use('/demo-owner', demoOwnerRouter);
  app.use('/demo', demoPublicRouter);
  app.use('/platform', platformRouter);
  app.use('/api', apiRouter);
  app.use((_req,res) => {res.status(404).json({error:'Not found'});});
  app.use((_error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({error:'CLINXEL operation failed. No change confirmed.'});
  });
  return app;
}
export function startEdge() {
  // No production mode, SQLite fallback, migration credential or other project.
  // The Edge bundle pins this mode at build time. Never mutate Deno's read-only environment.
  if (process.env.PMP_MODE !== 'edge-staging') throw new Error('CLINXEL Edge requires staging mode.');
  initializeDatabase();
  createEdgeApp().listen(8000);
}
