import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'CareerDot',
    description:
      'Local-first placement assistant for profile maintenance, job radar, scheduling, and application tracking.',
    version: '0.1.0',
    minimum_chrome_version: '114',
    permissions: ['storage', 'alarms', 'notifications'],
    icons: {
      16: 'icons/icon-16.png',
      32: 'icons/icon-32.png',
      48: 'icons/icon-48.png',
      128: 'icons/icon-128.png',
    },
  },
});
