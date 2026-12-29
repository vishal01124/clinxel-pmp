/// <reference types="vite/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import PagesPreview from './PagesPreview';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {import.meta.env.MODE === 'pages' ? <PagesPreview /> : <App />}
  </StrictMode>
);
