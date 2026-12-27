import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __nstseDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export type BrowserPlatform = 'ios' | 'android' | 'desktop_chromium' | 'firefox' | 'other';

function detectPlatform(): BrowserPlatform {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    return 'ios';
  }
  if (/android/.test(ua)) return 'android';
  if (/firefox/.test(ua)) return 'firefox';
  if (/chrome|chromium|edg|brave|opera|opr/.test(ua)) return 'desktop_chromium';
  return 'other';
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__nstseDeferredInstallPrompt ?? null : null
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkIsStandalone());
  const [platform] = useState<BrowserPlatform>(() => detectPlatform());
  const [isInIframe] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  });
  const [offlineReady, setOfflineReady] = useState<boolean>(false);

  useEffect(() => {
    setIsInstalled(checkIsStandalone());
    if (window.__nstseDeferredInstallPrompt) {
      setDeferredPrompt(window.__nstseDeferredInstallPrompt);
    }

    const syncPrompt = () => {
      setDeferredPrompt(window.__nstseDeferredInstallPrompt ?? null);
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      window.__nstseDeferredInstallPrompt = e as BeforeInstallPromptEvent;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      window.__nstseDeferredInstallPrompt = null;
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const displayModeQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('nstse-pwa-prompt-ready', syncPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('nstse-pwa-installed', handleAppInstalled);
    displayModeQuery.addEventListener('change', handleDisplayModeChange);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg?.active || reg?.installing || reg?.waiting) {
            setOfflineReady(true);
          }
        })
        .catch(() => {});

      navigator.serviceWorker.ready
        .then(() => {
          setOfflineReady(true);
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('nstse-pwa-prompt-ready', syncPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('nstse-pwa-installed', handleAppInstalled);
      displayModeQuery.removeEventListener('change', handleDisplayModeChange);
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = deferredPrompt ?? window.__nstseDeferredInstallPrompt ?? null;
    if (!promptEvent) return 'unavailable';

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      window.__nstseDeferredInstallPrompt = null;
      setDeferredPrompt(null);
      if (outcome === 'accepted') {
        setIsInstalled(true);
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      window.__nstseDeferredInstallPrompt = null;
      setDeferredPrompt(null);
      return 'unavailable';
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS: platform === 'ios',
    platform,
    isInIframe,
    offlineReady,
    install,
  };
}
