import { KeyRound, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  apiKey: string;
  onSaveApiKey: (key: string) => void;
  serverGeminiConfigured: boolean;
}

export function SettingsDrawer({
  open,
  onClose,
  apiKey,
  onSaveApiKey,
  serverGeminiConfigured,
}: SettingsDrawerProps) {
  const [draft, setDraft] = useState(apiKey);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDraft(apiKey);
    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 0);

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKey);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose, apiKey]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gemini-settings-title"
    >
      <div
        ref={dialogRef}
        className="flex h-full w-full max-w-md flex-col justify-between border-l p-6"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
          color: 'var(--ink)',
        }}
      >
        <div>
          <div className="flex items-center justify-between border-b pb-4" style={{ borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
              <h2 id="gemini-settings-title" className="text-base font-semibold">
                Gemini Engine Configuration
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close engine configuration"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded border transition-colors"
              style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 space-y-4 text-sm">
            <div
              className="rounded border p-3.5"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
              }}
            >
              <div className="flex items-center gap-2 font-medium">
                <ShieldCheck className="h-4 w-4" style={{ color: 'var(--verified)' }} aria-hidden="true" />
                <span>Server Environment Status</span>
              </div>
              <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                {serverGeminiConfigured
                  ? 'Server GEMINI_API_KEY is active. You can still override it per session below.'
                  : 'No server GEMINI_API_KEY detected. Relay uses the deterministic verification engine automatically until a session key is supplied.'}
              </p>
            </div>

            <div>
              <label htmlFor="byok-gemini-key" className="block text-sm font-medium">
                Session Gemini API Key (optional)
              </label>
              <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                Stored in browser sessionStorage only and sent via x-gemini-api-key header. Cleared when the tab closes.
              </p>
              <input
                ref={inputRef}
                id="byok-gemini-key"
                type="password"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="AIza..."
                autoComplete="off"
                className="font-mono-data mt-2 w-full rounded border px-3 py-2.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--ink)',
                }}
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
          <button
            type="button"
            onClick={() => {
              setDraft('');
              onSaveApiKey('');
              onClose();
            }}
            className="min-h-[44px] rounded border px-4 py-2 text-sm font-medium transition-colors"
            style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
          >
            Use Deterministic Fallback
          </button>
          <button
            type="button"
            onClick={() => {
              onSaveApiKey(draft.trim());
              onClose();
            }}
            className="min-h-[44px] rounded px-4 py-2 text-sm font-semibold transition-colors"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-ink)',
            }}
          >
            Save Session Key
          </button>
        </div>
      </div>
    </div>
  );
}
