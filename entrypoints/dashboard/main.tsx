import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/src/assets/main.css';
import { DashboardApp } from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <DashboardApp />
    </StrictMode>,
  );
}
