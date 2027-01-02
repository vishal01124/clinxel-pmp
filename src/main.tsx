/// <reference types="vite/client" />
import { StrictMode,lazy,Suspense } from 'react';
import { createRoot } from 'react-dom/client';
const App=lazy(()=>import('./App'));
const DemoPublicPage=lazy(()=>import('./pages/DemoEdc'));
const PagesPreview=lazy(()=>import('./PagesPreview'));
import EdgeLogin from './EdgeLogin';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<main className="p-8 text-slate-600" role="status">Loading workspace…</main>}>{import.meta.env.MODE === 'edge-staging' && location.hash.startsWith('#demo=') ? <DemoPublicPage /> : import.meta.env.MODE === 'pages' ? <PagesPreview /> : import.meta.env.MODE === 'edge-staging' ? <EdgeLogin /> : <App />}</Suspense>
  </StrictMode>
);
