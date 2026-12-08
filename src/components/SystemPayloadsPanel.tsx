import { Check, Copy, Volume2, VolumeX } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CompiledSystemPayloads, VerificationResult } from '../core/types.js';
import { CodePayloadViewer } from './CodePayloadViewer.js';

interface SystemPayloadsPanelProps {
  result: VerificationResult;
  payloads: CompiledSystemPayloads;
}

type TabKey = 'script' | 'fhir' | 'cap' | 'provenance';

/**
 * Tabbed interoperability output panel rendering the dispatch voice script,
 * HL7 FHIR R4 bundle, OASIS CAP v1.2 alert XML, and field provenance table.
 */
export const SystemPayloadsPanel = memo(function SystemPayloadsPanel({ result, payloads }: SystemPayloadsPanelProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('script');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabRefs = useRef<Record<TabKey, HTMLButtonElement | null>>({
    script: null,
    fhir: null,
    cap: null,
    provenance: null,
  });

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleCopy = useCallback(async (label: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(label);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  }, []);

  const handleDownload = useCallback((filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }, []);

  const handleCopyClick = useCallback(
    (label: string, content: string) => {
      void handleCopy(label, content);
    },
    [handleCopy]
  );

  const handleToggleSpeech = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(result.responderScript);
    utterance.rate = 1.02;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const fhirText = useMemo(() => JSON.stringify(payloads.fhirBundle, null, 2), [payloads.fhirBundle]);
  const capText = payloads.capXml;
  const packetSlug = result.packetId.toLowerCase();

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'script', label: 'Responder Script' },
    { key: 'fhir', label: 'HL7 FHIR R4' },
    { key: 'cap', label: 'OASIS CAP v1.2' },
    { key: 'provenance', label: `Provenance (${result.facts.length})` },
  ];

  const activateTab = (key: TabKey) => {
    setActiveTab(key);
    tabRefs.current[key]?.focus();
  };

  return (
    <div className="mt-5 rounded border" style={{ borderColor: 'var(--border)' }}>
      <div
        role="tablist"
        aria-label="Complex system output adapters"
        className="flex flex-wrap border-b"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-subtle)' }}
      >
        {tabs.map((tab, idx) => {
          const selected = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              ref={(el) => {
                tabRefs.current[tab.key] = el;
              }}
              id={`tab-${tab.key}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`tabpanel-${tab.key}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.key)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  activateTab(tabs[(idx + 1) % tabs.length].key);
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  activateTab(tabs[(idx - 1 + tabs.length) % tabs.length].key);
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  activateTab(tabs[0].key);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  activateTab(tabs[tabs.length - 1].key);
                }
              }}
              className="min-h-[44px] border-b-2 px-3.5 py-2 text-xs font-semibold transition-colors"
              style={{
                borderColor: selected ? 'var(--accent)' : 'transparent',
                color: selected ? 'var(--ink)' : 'var(--ink-muted)',
                backgroundColor: selected ? 'var(--surface)' : 'transparent',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        id={`tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tab-${activeTab}`}
        className="p-4"
      >
        {activeTab === 'script' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
                Ready-to-Read 112 / 108 / ER Intake Dispatch Script
              </span>
              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleSpeech}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium"
                  style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                >
                  {speaking ? (
                    <>
                      <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Stop Readback</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Read Aloud</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy('script', result.responderScript)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium"
                  style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                >
                  {copiedKey === 'script' ? (
                    <Check className="h-3.5 w-3.5" style={{ color: 'var(--verified)' }} aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedKey === 'script' ? 'Copied' : 'Copy Script'}</span>
                </button>
              </div>
            </div>
            <p
              className="mt-3 rounded border p-3.5 text-sm leading-relaxed"
              style={{
                backgroundColor: 'var(--bg)',
                borderColor: 'var(--border)',
              }}
            >
              {result.responderScript}
            </p>
          </div>
        )}

        {activeTab === 'fhir' && (
          <CodePayloadViewer
            payloadKey="fhir"
            heading="HL7 FHIR R4 Collection Bundle (with DetectedIssue Safety Records)"
            copyLabel="Copy JSON"
            copied={copiedKey === 'fhir'}
            content={fhirText}
            filename={`${packetSlug}-fhir-r4.json`}
            mimeType="application/json"
            preAriaLabel="HL7 FHIR R4 JSON payload"
            onCopy={handleCopyClick}
            onDownload={handleDownload}
          />
        )}

        {activeTab === 'cap' && (
          <CodePayloadViewer
            payloadKey="cap"
            heading="OASIS Common Alerting Protocol v1.2 XML Payload"
            copyLabel="Copy XML"
            copied={copiedKey === 'cap'}
            content={capText}
            filename={`${packetSlug}-cap-v12.xml`}
            mimeType="application/xml"
            preAriaLabel="OASIS CAP v1.2 XML payload"
            onCopy={handleCopyClick}
            onDownload={handleDownload}
          />
        )}

        {activeTab === 'provenance' && (
          <div>
            <span className="block text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
              Source-to-Action Evidence Trace
            </span>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border)', color: 'var(--ink-muted)' }}>
                    <th className="py-2 pr-3 font-semibold">Signal</th>
                    <th className="py-2 pr-3 font-semibold">Channel</th>
                    <th className="py-2 pr-3 font-semibold">Source Excerpt</th>
                    <th className="py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {result.facts.map((fact) => (
                    <tr key={fact.id} className="border-b" style={{ borderColor: 'var(--border)' }}>
                      <td className="py-2 pr-3 font-medium">
                        {fact.label}: <span className="font-mono-data">{fact.value}</span>
                      </td>
                      <td className="py-2 pr-3 uppercase" style={{ color: 'var(--ink-muted)' }}>
                        {fact.sourceChannel}
                      </td>
                      <td className="py-2 pr-3" style={{ color: 'var(--ink-muted)' }}>
                        {fact.sourceExcerpt}
                      </td>
                      <td className="py-2 font-semibold">
                        <span style={{ color: fact.corroborated ? 'var(--verified)' : 'var(--caution)' }}>
                          {fact.corroborated ? 'Corroborated' : 'Unverified'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {result.facts.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-4 text-center" style={{ color: 'var(--ink-muted)' }}>
                        No structured entities extracted; human review requested.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
