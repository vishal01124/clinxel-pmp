/// <reference types="vite/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import PagesPreview from './PagesPreview';
import EdgeLogin from './EdgeLogin';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {import.meta.env.MODE === 'pages' ? <PagesPreview /> : import.meta.env.MODE === 'edge-staging' ? <EdgeLogin /> : <App />}
  </StrictMode>
);
