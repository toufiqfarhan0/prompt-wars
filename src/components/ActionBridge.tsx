import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Printer,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { memo } from 'react';
import type { CompiledSystemPayloads, VerificationResult } from '../core/types.js';
import { SystemPayloadsPanel } from './SystemPayloadsPanel.js';

interface ActionBridgeProps {
  result: VerificationResult | null;
  payloads: CompiledSystemPayloads | null;
  loading: boolean;
  error: string | null;
  fallbackReason?: string;
  completedIds: Record<string, boolean>;
  onToggleAction: (id: string) => void;
  onRetry: () => void;
}

/**
 * Right-pane triage bridge rendering deterministic safety status, blocked directives,
 * role-grouped interactive action checklists, and interoperability payload tabs.
 */
export const ActionBridge = memo(function ActionBridge({
  result,
  payloads,
  loading,
  error,
  fallbackReason,
  completedIds,
  onToggleAction,
  onRetry,
}: ActionBridgeProps) {
  if (error) {
    return (
      <section
        aria-labelledby="bridge-error-heading"
        role="alert"
        className="flex flex-col justify-center rounded-md border p-6"
        style={{
          backgroundColor: 'var(--blocked-bg)',
          borderColor: 'var(--blocked-border)',
          color: 'var(--blocked)',
        }}
      >
        <div className="flex items-center gap-2">
          <AlertOctagon className="h-5 w-5" aria-hidden="true" />
          <h2 id="bridge-error-heading" className="text-base font-semibold">
            Signal Verification Interrupted
          </h2>
        </div>
        <p className="mt-2 text-sm" style={{ color: 'var(--ink)' }}>
          {error}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-[44px] w-fit items-center gap-2 rounded px-4 py-2 text-sm font-semibold"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Retry Verification</span>
        </button>
      </section>
    );
  }

  if (loading && !result) {
    return (
      <section
        aria-label="Verification pipeline loading"
        aria-live="polite"
        className="flex flex-col justify-center rounded-md border p-6"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <p className="text-sm font-semibold">Running Multimodal Extraction and Safety Gate...</p>
        <div className="mt-4 space-y-2.5">
          {['1. Ingesting Unstructured Signals', '2. Schema Extraction', '3. Deterministic Safety Gate', '4. Compiling FHIR R4 & CAP v1.2'].map(
            (stage) => (
              <div
                key={stage}
                className="rounded border px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
              >
                {stage}
              </div>
            )
          )}
        </div>
      </section>
    );
  }

  if (!result || !payloads) {
    return (
      <section
        aria-labelledby="bridge-empty-heading"
        className="flex flex-col items-start justify-center rounded-md border p-6"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <ClipboardList className="h-6 w-6" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
        <h2 id="bridge-empty-heading" className="mt-3 text-base font-semibold">
          Awaiting Unstructured Signal Bundle
        </h2>
        <p className="mt-1 max-w-md text-sm" style={{ color: 'var(--ink-muted)' }}>
          Select a preset scenario or enter raw clinical notes, voice transcripts, sensor feeds, or attachments on the left, then click Convert to Verified Actions.
        </p>
      </section>
    );
  }

  const isCritical = result.severity === 'P1_CRITICAL';
  const hasContradiction = result.safetyStatus === 'CONTRADICTION_DETECTED';

  const statusTone = hasContradiction
    ? { bg: 'var(--blocked-bg)', border: 'var(--blocked-border)', text: 'var(--blocked)' }
    : result.safetyStatus === 'NEEDS_HUMAN_CHECK'
      ? { bg: 'var(--caution-bg)', border: 'var(--caution-border)', text: 'var(--caution)' }
      : { bg: 'var(--verified-bg)', border: 'var(--verified-border)', text: 'var(--verified)' };

  return (
    <section
      aria-labelledby="bridge-heading"
      aria-live="polite"
      aria-busy={loading}
      className="rounded-md border p-4 sm:p-5"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Top Triage & Safety Banner */}
      <div
        className="rounded border p-3.5"
        style={{
          backgroundColor: statusTone.bg,
          borderColor: statusTone.border,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="font-mono-data inline-flex items-center rounded px-2.5 py-1 text-xs font-bold"
              style={{
                backgroundColor: isCritical ? 'var(--accent)' : 'var(--ink)',
                color: isCritical ? 'var(--accent-ink)' : 'var(--surface)',
              }}
            >
              {result.severity.replace('_', ' ')}
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: statusTone.text }}>
              {hasContradiction ? (
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{result.safetyStatus.replaceAll('_', ' ')}</span>
            </span>
          </div>
          <div className="no-print flex items-center gap-2">
            <span
              className="font-mono-data rounded border px-2 py-0.5 text-xs"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--ink-muted)',
              }}
            >
              {result.engineMode} ({result.metrics.latencyMs}ms)
            </span>
            <button
              type="button"
              onClick={() => window.print()}
              aria-label="Print triage card"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded border px-2.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <h2 id="bridge-heading" className="mt-2.5 text-base font-semibold">
          {result.summary}
        </h2>
        <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
          Packet {result.packetId} · Location: {result.location}
        </p>

        {fallbackReason && (
          <p className="mt-2 text-xs font-medium" style={{ color: 'var(--caution)' }}>
            {fallbackReason}
          </p>
        )}
      </div>

      {/* Deterministic Gate Counts */}
      <dl className="tabular-nums mt-4 grid grid-cols-1 gap-2.5 text-center min-[380px]:grid-cols-3">
        <div className="min-w-0 rounded border px-2.5 py-2" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
          <dt className="break-words text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
            Verified Actions
          </dt>
          <dd className="font-mono-data mt-0.5 text-lg font-bold" style={{ color: 'var(--verified)' }}>
            {result.metrics.verifiedCount}
          </dd>
        </div>
        <div className="min-w-0 rounded border px-2.5 py-2" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
          <dt className="break-words text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
            Blocked Unsafe
          </dt>
          <dd className="font-mono-data mt-0.5 text-lg font-bold" style={{ color: 'var(--blocked)' }}>
            {result.metrics.blockedCount}
          </dd>
        </div>
        <div className="min-w-0 rounded border px-2.5 py-2" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
          <dt className="break-words text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
            Needs Confirmation
          </dt>
          <dd className="font-mono-data mt-0.5 text-lg font-bold" style={{ color: 'var(--caution)' }}>
            {result.metrics.confirmationCount}
          </dd>
        </div>
      </dl>

      {/* Safety Gate Findings */}
      {result.findings.length > 0 && (
        <div className="mt-5" role="alert" aria-label="Deterministic safety gate findings">
          <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
            Safety Gate Intercepts & Warnings
          </h3>
          <ul className="mt-2 space-y-2">
            {result.findings.map((finding) => {
              const isBlocker = finding.severity === 'BLOCKER';
              return (
                <li
                  key={finding.id}
                  className="rounded border p-3"
                  style={{
                    backgroundColor: isBlocker ? 'var(--blocked-bg)' : 'var(--caution-bg)',
                    borderColor: isBlocker ? 'var(--blocked-border)' : 'var(--caution-border)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 text-xs font-bold"
                      style={{ color: isBlocker ? 'var(--blocked)' : 'var(--caution)' }}
                    >
                      {isBlocker ? (
                        <AlertOctagon className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {finding.severity}: {finding.title}
                      </span>
                    </span>
                    <span className="font-mono-data max-w-full break-all text-xs" style={{ color: 'var(--ink-muted)' }}>
                      {finding.code}
                    </span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--ink)' }}>
                    {finding.rationale}
                  </p>
                  <p className="mt-1 text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
                    Remediation: {finding.remediation}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Blocked Orders / Routes */}
      {result.blockedActions.length > 0 && (
        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--blocked)' }}>
            Blocked Directives (Withheld by Safety Gate)
          </h3>
          <ul className="mt-2 space-y-1.5">
            {result.blockedActions.map((blocked) => (
              <li
                key={blocked.id}
                className="rounded border px-3 py-2 text-xs line-through"
                style={{
                  backgroundColor: 'var(--bg)',
                  borderColor: 'var(--blocked-border)',
                  color: 'var(--ink-muted)',
                }}
              >
                <span className="font-semibold">{blocked.title}.</span> {blocked.blockReason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Interactive Verified Action Checklist */}
      <div className="mt-5">
        <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
          Verified Life-Saving Action Checklist
        </h3>
        <ul className="mt-2 space-y-2">
          {result.verifiedActions.map((action) => {
            const done = Boolean(completedIds[action.id]);
            const labelId = `action-label-${action.id}`;
            return (
              <li key={action.id}>
                <div
                  className="flex min-h-[44px] items-start gap-3 rounded border p-3 transition-colors"
                  style={{
                    backgroundColor: done ? 'var(--verified-bg)' : 'var(--bg)',
                    borderColor: done ? 'var(--verified-border)' : 'var(--border)',
                  }}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={done}
                    aria-labelledby={labelId}
                    onClick={() => onToggleAction(action.id)}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded border transition-colors"
                    style={{
                      borderColor: done ? 'var(--verified)' : 'var(--border-strong)',
                      backgroundColor: done ? 'var(--verified)' : 'var(--surface)',
                      color: done ? 'var(--surface)' : 'transparent',
                    }}
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <div className="min-w-0 flex-1 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        id={labelId}
                        className={`text-sm font-semibold ${done ? 'line-through' : ''}`}
                      >
                        {action.title}
                      </span>
                      <span
                        className="font-mono-data inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium"
                        style={{
                          borderColor: 'var(--border)',
                          backgroundColor: 'var(--surface)',
                          color: 'var(--ink-muted)',
                        }}
                      >
                        <CheckCircle2 className="h-3 w-3" style={{ color: 'var(--verified)' }} aria-hidden="true" />
                        <span>{action.role}</span>
                      </span>
                    </div>
                    <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                      {action.detail}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Complex System Payloads & Provenance */}
      <SystemPayloadsPanel result={result} payloads={payloads} />
    </section>
  );
});
