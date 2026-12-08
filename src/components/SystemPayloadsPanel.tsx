import { Check, Copy, Download, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CompiledSystemPayloads, VerificationResult } from '../core/types.js';

interface SystemPayloadsPanelProps {
  result: VerificationResult;
  payloads: CompiledSystemPayloads;
}

type TabKey = 'script' | 'fhir' | 'cap' | 'provenance';

export function SystemPayloadsPanel({ result, payloads }: SystemPayloadsPanelProps) {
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

  const handleCopy = async (label: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(label);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleDownload = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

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

  const fhirText = JSON.stringify(payloads.fhirBundle, null, 2);
  const capText = payloads.capXml;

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
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
                HL7 FHIR R4 Collection Bundle (with DetectedIssue Safety Records)
              </span>
              <div className="no-print flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy('fhir', fhirText)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium"
                  style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{copiedKey === 'fhir' ? 'Copied' : 'Copy JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleDownload(`${result.packetId.toLowerCase()}-fhir-r4.json`, fhirText, 'application/json')
                  }
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium"
                  style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export</span>
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
            <pre tabIndex={0} aria-label="HL7 FHIR R4 JSON payload"
              className="font-mono-data mt-3 max-h-72 overflow-auto rounded border p-3 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--bg)',
                borderColor: 'var(--border)',
              }}
            >
              {fhirText}
            </pre>
          </div>
        )}

        {activeTab === 'cap' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
                OASIS Common Alerting Protocol v1.2 XML Payload
              </span>
              <div className="no-print flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy('cap', capText)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium"
                  style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{copiedKey === 'cap' ? 'Copied' : 'Copy XML'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleDownload(`${result.packetId.toLowerCase()}-cap-v12.xml`, capText, 'application/xml')
                  }
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium"
                  style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export</span>
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
            <pre tabIndex={0} aria-label="OASIS CAP v1.2 XML payload"
              className="font-mono-data mt-3 max-h-72 overflow-auto rounded border p-3 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--bg)',
                borderColor: 'var(--border)',
              }}
            >
              {capText}
            </pre>
          </div>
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
}
