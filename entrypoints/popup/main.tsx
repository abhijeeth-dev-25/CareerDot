import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/src/assets/main.css';
import { PopupApp } from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <PopupApp />
    </StrictMode>,
  );
}
