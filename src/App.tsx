import { KeyRound, Moon, ShieldCheck, Sun } from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ActionBridge } from './components/ActionBridge.tsx';
import { IntakeBench } from './components/IntakeBench.tsx';
import { compileSystemPayloads } from './core/adapters.js';
import { extractSignalsDeterministically } from './core/fallbackExtractor.js';
import { assertValidSignalBundle, evaluateSafetyGate } from './core/safetyGate.js';
import { PRESET_SCENARIOS, type PresetScenario } from './core/scenarios.js';
import type { CompiledSystemPayloads, SignalBundle, VerificationResult } from './core/types.js';

const LazySettingsDrawer = lazy(() =>
  import('./components/SettingsDrawer.tsx').then((m) => ({ default: m.SettingsDrawer }))
);

type VisualTheme = 'daylight' | 'night';

interface TriageApiResponse {
  result: VerificationResult;
  payloads: CompiledSystemPayloads;
  fallbackReason?: string;
}

class ApiHttpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiHttpError';
  }
}

export function App() {
  const [theme, setTheme] = useState<VisualTheme>('daylight');
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(PRESET_SCENARIOS[0].id);
  const [bundle, setBundle] = useState<SignalBundle>(PRESET_SCENARIOS[0].bundle);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [payloads, setPayloads] = useState<CompiledSystemPayloads | null>(null);
  const [fallbackReason, setFallbackReason] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedIds, setCompletedIds] = useState<Record<string, boolean>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [drawerMounted, setDrawerMounted] = useState(false);
  const [serverGeminiConfigured, setServerGeminiConfigured] = useState(false);
  const [apiKey, setApiKey] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem('relay_gemini_key') || '';
    } catch {
      return '';
    }
  });

  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { geminiConfigured?: boolean } | null) => {
        if (data && typeof data.geminiConfigured === 'boolean') {
          setServerGeminiConfigured(data.geminiConfigured);
        }
      })
      .catch(() => {
        // Offline / static mode remains functional via local deterministic core
      });
  }, []);

  const executeTriage = useCallback(
    async (targetBundle: SignalBundle) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      setLoading(true);
      setError(null);
      setFallbackReason(undefined);

      try {
        assertValidSignalBundle(targetBundle);

        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (apiKey.trim().length > 10) {
          headers['x-gemini-api-key'] = apiKey.trim();
        }

        const response = await fetch('/api/triage', {
          method: 'POST',
          headers,
          body: JSON.stringify(targetBundle),
          signal: controller.signal,
        });

        if (!response.ok) {
          const errBody = (await response.json().catch(() => null)) as { message?: string } | null;
          throw new ApiHttpError(errBody?.message || `Verification API returned HTTP ${response.status}`);
        }

        const data = (await response.json()) as TriageApiResponse;
        if (seq !== requestSeqRef.current) return;

        setResult(data.result);
        setPayloads(data.payloads);
        setFallbackReason(data.fallbackReason);
        setCompletedIds({});
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;

        // Surface explicit validation and server HTTP errors cleanly rather than hiding them
        if (err instanceof ApiHttpError || (err instanceof Error && err.name === 'SignalValidationError')) {
          setError(err.message);
          setLoading(false);
          return;
        }

        // Only fall back to in-browser deterministic core when network/API server is unreachable
        try {
          assertValidSignalBundle(targetBundle);
          const start = performance.now();
          const extracted = extractSignalsDeterministically(targetBundle);
          const localResult = evaluateSafetyGate(extracted, {
            engineMode: 'deterministic-fallback',
            latencyMs: Math.max(1, Math.round(performance.now() - start)),
          });
          const localPayloads = compileSystemPayloads(extracted, localResult);
          setResult(localResult);
          setPayloads(localPayloads);
          setFallbackReason('API server unreachable; executed in-browser deterministic safety core.');
          setCompletedIds({});
        } catch (localErr) {
          setError(localErr instanceof Error ? localErr.message : 'Unable to evaluate signal bundle.');
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [apiKey]
  );

  const didBootRef = useRef(false);

  // Cold-start first-screen proof: immediately run Scenario 1 once
  useEffect(() => {
    if (didBootRef.current) return;
    didBootRef.current = true;
    void executeTriage(PRESET_SCENARIOS[0].bundle);
  }, [executeTriage]);

  const handleSelectScenario = useCallback(
    (scenario: PresetScenario) => {
      setActiveScenarioId(scenario.id);
      setBundle(scenario.bundle);
      void executeTriage(scenario.bundle);
    },
    [executeTriage]
  );

  const handleUpdateBundle = useCallback((next: SignalBundle) => {
    setActiveScenarioId(next.scenarioId ?? null);
    setBundle(next);
  }, []);

  const handleClear = useCallback(() => {
    abortRef.current?.abort();
    requestSeqRef.current += 1;
    setActiveScenarioId(null);
    setBundle({
      rawText: '',
      voiceTranscript: '',
      telemetryFeed: '',
      attachments: [],
    });
    setResult(null);
    setPayloads(null);
    setError(null);
    setFallbackReason(undefined);
    setCompletedIds({});
    setLoading(false);
  }, []);

  const handleRunTriage = useCallback(() => {
    void executeTriage(bundle);
  }, [bundle, executeTriage]);

  const handleToggleAction = useCallback((id: string) => {
    setCompletedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const handleSaveApiKey = useCallback((nextKey: string) => {
    setApiKey(nextKey);
    try {
      if (nextKey) {
        window.sessionStorage.setItem('relay_gemini_key', nextKey);
      } else {
        window.sessionStorage.removeItem('relay_gemini_key');
      }
    } catch {
      // Ignore sessionStorage restrictions
    }
  }, []);

  const engineBadgeText =
    apiKey.trim().length > 10 || serverGeminiConfigured
      ? 'Gemini 3.5 Live + Safety Gate'
      : 'Deterministic Safety Gate';

  return (
    <div className="min-h-screen" style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)' }}>
      <a
        href="#main-workbench"
        className="skip-link inline-flex min-h-[44px] items-center rounded px-3 py-2 text-xs font-semibold"
        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
      >
        Skip to triage workbench
      </a>

      <header
        className="no-print border-b"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <svg
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect x="1" y="1" width="26" height="26" rx="4" stroke="currentColor" strokeWidth="1.75" />
              <path
                d="M6 15H10.5L12.5 9.5L15.5 18.5L17.5 13H22"
                stroke="var(--accent)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div>
              <h1 className="text-base font-bold tracking-tight">Relay</h1>
              <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                Messy multimodal inputs to verified life-saving actions, FHIR R4, and CAP v1.2
              </p>
            </div>
          </div>

          <nav aria-label="Workbench utilities" className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
            >
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--verified)' }} aria-hidden="true" />
              <span>{engineBadgeText}</span>
            </span>

            <button
              type="button"
              onClick={() => {
                setDrawerMounted(true);
                setSettingsOpen(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Gemini Key</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'daylight' ? 'night' : 'daylight'))}
              aria-label={`Switch to ${theme === 'daylight' ? 'Night Dispatch' : 'Field Daylight'} theme`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
            >
              {theme === 'daylight' ? (
                <>
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Night Dispatch</span>
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Field Daylight</span>
                </>
              )}
            </button>
          </nav>
        </div>
      </header>

      <main id="main-workbench" className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="no-print lg:col-span-5">
            <IntakeBench
              scenarios={PRESET_SCENARIOS}
              activeScenarioId={activeScenarioId}
              bundle={bundle}
              loading={loading}
              onSelectScenario={handleSelectScenario}
              onUpdateBundle={handleUpdateBundle}
              onClear={handleClear}
              onRunTriage={handleRunTriage}
            />
          </div>

          <div className="lg:col-span-7">
            <ActionBridge
              result={result}
              payloads={payloads}
              loading={loading}
              error={error}
              fallbackReason={fallbackReason}
              completedIds={completedIds}
              onToggleAction={handleToggleAction}
              onRetry={handleRunTriage}
            />
          </div>
        </div>
      </main>

      <footer
        className="no-print mx-auto max-w-7xl px-4 pb-6 pt-2 text-xs sm:px-6"
        style={{ color: 'var(--ink-muted)' }}
      >
        Decision-support triage bridge only. Confirm outputs with a clinician or dispatcher before executing field interventions.
      </footer>

      {drawerMounted && (
        <Suspense fallback={null}>
          <LazySettingsDrawer
            open={settingsOpen}
            onClose={handleCloseDrawer}
            apiKey={apiKey}
            onSaveApiKey={handleSaveApiKey}
            serverGeminiConfigured={serverGeminiConfigured}
          />
        </Suspense>
      )}
    </div>
  );
}
