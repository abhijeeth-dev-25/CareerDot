import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/src/assets/main.css';
import { ThemeProvider } from '@/src/shared/theme/ThemeProvider';
import { DashboardApp } from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ThemeProvider>
        <DashboardApp />
      </ThemeProvider>
    </StrictMode>,
  );
}
