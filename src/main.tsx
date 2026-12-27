import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __nstseDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

// Capture beforeinstallprompt globally before React mounts so it is never lost
// while the user is on the Login screen.
if (typeof window !== 'undefined') {
  window.__nstseDeferredInstallPrompt = null;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    window.__nstseDeferredInstallPrompt = e as BeforeInstallPromptEvent;
    window.dispatchEvent(new CustomEvent('nstse-pwa-prompt-ready'));
  });

  window.addEventListener('appinstalled', () => {
    window.__nstseDeferredInstallPrompt = null;
    window.dispatchEvent(new CustomEvent('nstse-pwa-installed'));
  });

  if ('serviceWorker' in navigator) {
    registerSW({ immediate: true });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
