import '@fontsource-variable/jost';
import './styles/base.css';
import { initTheme } from './app/theme';

async function start(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) return;
  initTheme();

  if (__LOCAL__) {
    // Local-only modules (editor + local API client) are removed from production builds.
    const { bootLocal } = await import('./local/boot');
    await bootLocal(root);
  } else {
    const { bootPublic } = await import('./app/boot');
    await bootPublic(root);
  }
}

void start();
