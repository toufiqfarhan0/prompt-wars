import { Check, Copy, Download } from 'lucide-react';
import { memo } from 'react';

export interface CodePayloadViewerProps {
  readonly payloadKey: string;
  readonly heading: string;
  readonly copyLabel: string;
  readonly copied: boolean;
  readonly content: string;
  readonly filename: string;
  readonly mimeType: string;
  readonly preAriaLabel: string;
  readonly onCopy: (key: string, content: string) => void;
  readonly onDownload: (filename: string, content: string, mimeType: string) => void;
}

/**
 * Shared accessible toolbar and scrollable monospace viewport for structured
 * FHIR R4 JSON and OASIS CAP v1.2 XML integration payloads.
 */
export const CodePayloadViewer = memo(function CodePayloadViewer({
  payloadKey,
  heading,
  copyLabel,
  copied,
  content,
  filename,
  mimeType,
  preAriaLabel,
  onCopy,
  onDownload,
}: CodePayloadViewerProps) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
          {heading}
        </span>
        <div className="no-print flex items-center gap-2">
          <button
            type="button"
            onClick={() => onCopy(payloadKey, content)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium"
            style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" style={{ color: 'var(--verified)' }} aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copied ? 'Copied' : copyLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => onDownload(filename, content, mimeType)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium"
            style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export</span>
          </button>
        </div>
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre tabIndex={0} aria-label={preAriaLabel}
        className="font-mono-data mt-3 max-h-72 overflow-auto rounded border p-3 text-xs leading-relaxed"
        style={{
          backgroundColor: 'var(--bg)',
          borderColor: 'var(--border)',
        }}
      >
        {content}
      </pre>
    </div>
  );
});
