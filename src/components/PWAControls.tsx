import React, { useState } from 'react';
import { Check, Copy, Download, ExternalLink, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface PWAInstallButtonProps {
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ className = '' }) => {
  const { isInstallable, isInstalled, platform, isInIframe, offlineReady, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dismissNote, setDismissNote] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    setDismissNote(false);
    if (isInstallable) {
      const result = await install();
      if (result === 'accepted') {
        return;
      }
      if (result === 'dismissed') {
        setDismissNote(true);
        setShowGuide(true);
        return;
      }
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const guideTitle =
    platform === 'ios'
      ? 'Install on iPhone or iPad'
      : platform === 'android'
      ? 'Install Offline App on Android'
      : 'Install Offline App';

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        aria-label="Install Offline App"
        className={`inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${className}`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Install Offline App</span>
        <span className="sm:hidden">Install App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-title"
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="pwa-install-title" className="text-lg font-semibold text-slate-900">
                  {guideTitle}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {offlineReady
                    ? 'Offline files are cached and ready on this device.'
                    : 'Use this app offline anytime from your home screen or desktop.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close installation guide"
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {dismissNote && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Installation was cancelled. You can install anytime using the steps below.
              </p>
            )}

            {isInIframe && (
              <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-3.5 text-xs text-blue-950 space-y-2.5">
                <p className="leading-relaxed">
                  Your browser blocks one-tap app installation inside a preview frame. Open this app in its own browser tab first, then click <strong>Install Offline App</strong>.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 font-semibold text-white hover:bg-blue-800 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    Open in New Tab
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex items-center gap-1.5 rounded-md border border-blue-300 bg-white px-3 py-1.5 font-semibold text-blue-800 hover:bg-blue-100 transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        Copy App Link
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            <div className="mt-4 text-sm text-slate-700 leading-relaxed space-y-2">
              {platform === 'ios' && (
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Open this site in <strong>Safari</strong>.
                  </li>
                  <li>
                    Tap the <strong>Share</strong> button in the browser bar.
                  </li>
                  <li>
                    Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                  </li>
                </ol>
              )}

              {platform === 'android' && (
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Tap the browser <strong>Menu (⋮)</strong> in the top-right corner.
                  </li>
                  <li>
                    Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </li>
                  <li>
                    Confirm by tapping <strong>Install</strong>.
                  </li>
                </ol>
              )}

              {platform === 'desktop_chromium' && (
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Look for the <strong>Install icon</strong> on the right side of the browser address bar.
                  </li>
                  <li>
                    Or open the browser <strong>Menu (⋮)</strong> → <strong>Save and share</strong> / <strong>Apps</strong> → <strong>Install NSTSE Class 9 Offline Prep</strong>.
                  </li>
                  <li>
                    Confirm <strong>Install</strong> to launch it as a standalone offline desktop app.
                  </li>
                </ol>
              )}

              {(platform === 'firefox' || platform === 'other') && (
                <p>
                  This browser does not support automatic one-tap web app install. Open this link in <strong>Chrome</strong>, <strong>Edge</strong>, or <strong>Safari</strong> to install NSTSE Class 9 Prep as an offline app.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-slate-900 py-2.5 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 shadow-md no-print"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
      <span>Offline Mode Active — Full Question Bank & Local Analytics Ready</span>
    </div>
  );
};
