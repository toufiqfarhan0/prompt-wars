import {
  Activity,
  AlertCircle,
  FileText,
  Image as ImageIcon,
  Mic,
  MicOff,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import type { PresetScenario } from '../core/scenarios.js';
import type { SignalAttachment, SignalBundle } from '../core/types.js';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface IntakeBenchProps {
  scenarios: PresetScenario[];
  activeScenarioId: string | null;
  bundle: SignalBundle;
  loading: boolean;
  onSelectScenario: (scenario: PresetScenario) => void;
  onUpdateBundle: (next: SignalBundle) => void;
  onClear: () => void;
  onRunTriage: () => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read attachment file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Multimodal signal capture workbench supporting text notes, Web Speech voice dictation,
 * regulatory/sensor telemetry feeds, and image/audio/document attachments.
 */
export const IntakeBench = memo(function IntakeBench({
  scenarios,
  activeScenarioId,
  bundle,
  loading,
  onSelectScenario,
  onUpdateBundle,
  onClear,
  onRunTriage,
}: IntakeBenchProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [recording, setRecording] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const handleToggleMic = () => {
    setVoiceNote(null);

    if (recording && recognitionRef.current) {
      recognitionRef.current.stop();
      setRecording(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechCtor) {
      setVoiceNote(
        'Live SpeechRecognition is unavailable in this browser. Type or paste a voice transcript below, or attach an audio file for Gemini.'
      );
      return;
    }

    const recognition = new SpeechCtor();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = 'en-IN';

    recognition.onresult = (event) => {
      let appended = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        if (event.results[i].isFinal) {
          appended += `${event.results[i][0].transcript} `;
        }
      }
      if (appended.trim()) {
        onUpdateBundle({
          ...bundle,
          scenarioId: undefined,
          voiceTranscript: `${bundle.voiceTranscript ? `${bundle.voiceTranscript}\n` : ''}${appended.trim()}`,
        });
      }
    };

    recognition.onerror = (event) => {
      setVoiceNote(`Microphone error: ${event.error}. You can continue by typing or uploading audio.`);
      setRecording(false);
    };

    recognition.onend = () => {
      setRecording(false);
    };

    recognitionRef.current = recognition;
    recognition.start();
    setRecording(true);
  };

  const handleFileChange = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);

    const nextAttachments = [...bundle.attachments];
    for (const file of Array.from(files)) {
      if (nextAttachments.length >= 5) {
        setUploadError('Maximum 5 attachments per signal bundle.');
        break;
      }
      if (file.size > 1_500_000) {
        setUploadError(`${file.name} exceeds 1.5 MB limit.`);
        continue;
      }

      const isImage = file.type.startsWith('image/');
      const isAudio = file.type.startsWith('audio/');
      const isText = file.type === 'text/plain' || file.type === 'application/json';
      const isPdf = file.type === 'application/pdf';

      if (!isImage && !isAudio && !isText && !isPdf) {
        setUploadError(`${file.name} has unsupported type (${file.type || 'unknown'}).`);
        continue;
      }

      let extractedText: string | undefined;
      let base64Data: string | undefined;
      if (isText) {
        extractedText = (await file.text()).slice(0, 8000);
      } else {
        base64Data = await readFileAsBase64(file);
      }

      const attachment: SignalAttachment = {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        kind: isImage ? 'image' : isAudio ? 'audio' : 'document',
        base64Data,
        extractedText,
      };
      nextAttachments.push(attachment);
    }

    onUpdateBundle({
      ...bundle,
      scenarioId: undefined,
      attachments: nextAttachments,
    });

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removeAttachment = (id: string) => {
    onUpdateBundle({
      ...bundle,
      attachments: bundle.attachments.filter((a) => a.id !== id),
    });
  };

  return (
    <section
      aria-labelledby="intake-heading"
      className="flex flex-col rounded-md border p-4 sm:p-5"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
        <div>
          <h2 id="intake-heading" className="text-base font-semibold tracking-tight">
            Unstructured Intake Bench
          </h2>
          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
            Load a scenario or paste notes, voice, photos, and sensor feeds.
          </p>
        </div>
        <button
          type="button"
          onClick={onClear}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors"
          style={{ borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Clear Inputs</span>
        </button>
      </div>

      <div className="mt-4">
        <span className="block text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
          Instant Societal Scenarios
        </span>
        <div role="group" aria-label="Preset societal scenarios" className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {scenarios.map((sc) => {
            const isActive = activeScenarioId === sc.id;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => onSelectScenario(sc)}
                aria-pressed={isActive}
                className="flex min-h-[44px] flex-col items-start rounded border px-3 py-2 text-left transition-colors"
                style={{
                  backgroundColor: isActive ? 'var(--surface-subtle)' : 'var(--bg)',
                  borderColor: isActive ? 'var(--accent)' : 'var(--border)',
                  color: 'var(--ink)',
                }}
              >
                <span className="text-xs font-semibold">{sc.label}</span>
                <span className="mt-1 text-xs leading-snug" style={{ color: 'var(--ink-muted)' }}>
                  {sc.tagline}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <label htmlFor="raw-signal-input" className="flex items-center gap-1.5 text-xs font-semibold">
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Messy Clinical History / Eyewitness Notes / Incident Dump</span>
          </label>
          <textarea
            id="raw-signal-input"
            rows={5}
            value={bundle.rawText}
            onChange={(e) =>
              onUpdateBundle({ ...bundle, scenarioId: undefined, rawText: e.target.value })
            }
            placeholder="Paste fragmented discharge notes, prescriptions, WhatsApp forwards, or incident logs..."
            className="mt-1.5 w-full rounded border px-3 py-2 text-sm leading-relaxed"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border-strong)',
              color: 'var(--ink)',
            }}
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="voice-transcript-input" className="flex items-center gap-1.5 text-xs font-semibold">
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Voice Transcript / Live Microphone</span>
            </label>
            <button
              type="button"
              onClick={handleToggleMic}
              aria-pressed={recording}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor: recording ? 'var(--blocked-bg)' : 'var(--surface-subtle)',
                borderColor: recording ? 'var(--blocked)' : 'var(--border)',
                color: recording ? 'var(--blocked)' : 'var(--ink)',
              }}
            >
              {recording ? (
                <>
                  <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Stop Dictation</span>
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Record Voice</span>
                </>
              )}
            </button>
          </div>
          {voiceNote && (
            <p className="mt-1 text-xs" role="status" aria-live="polite" style={{ color: 'var(--caution)' }}>
              {voiceNote}
            </p>
          )}
          <textarea
            id="voice-transcript-input"
            rows={2}
            value={bundle.voiceTranscript}
            onChange={(e) =>
              onUpdateBundle({ ...bundle, scenarioId: undefined, voiceTranscript: e.target.value })
            }
            placeholder="Spoken caregiver, ASHA worker, or citizen call transcript..."
            className="mt-1.5 w-full rounded border px-3 py-2 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border-strong)',
              color: 'var(--ink)',
            }}
          />
        </div>

        <div>
          <label htmlFor="telemetry-feed-input" className="flex items-center gap-1.5 text-xs font-semibold">
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Weather / Traffic / Sensor / Regulatory Feed</span>
          </label>
          <textarea
            id="telemetry-feed-input"
            rows={2}
            value={bundle.telemetryFeed}
            onChange={(e) =>
              onUpdateBundle({ ...bundle, scenarioId: undefined, telemetryFeed: e.target.value })
            }
            placeholder="IMD rainfall alert, traffic sensor status, pulse oximeter log, or CDSCO recall notice..."
            className="mt-1.5 w-full rounded border px-3 py-2 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border-strong)',
              color: 'var(--ink)',
            }}
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Photos, Audio Clips, or Prescription Files</span>
            </span>
            <input
              ref={fileInputRef}
              id="signal-file-upload"
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,audio/*,text/plain,application/json,application/pdf"
              onChange={(e) => void handleFileChange(e.target.files)}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--ink)',
              }}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Attach File</span>
            </button>
          </div>

          {uploadError && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs" role="alert" style={{ color: 'var(--blocked)' }}>
              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{uploadError}</span>
            </p>
          )}

          {bundle.attachments.length > 0 && (
            <ul className="mt-2 space-y-1.5" aria-label="Attached signals">
              {bundle.attachments.map((att) => (
                <li
                  key={att.id}
                  className="flex items-center justify-between gap-2 rounded border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <span className="block break-words text-xs font-medium">{att.name}</span>
                    {att.extractedText && (
                      <span className="mt-0.5 block break-words text-xs" style={{ color: 'var(--ink-muted)' }}>
                        {att.extractedText}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeAttachment(att.id)}
                    aria-label={`Remove ${att.name}`}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded border"
                    style={{ borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-5 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
        <button
          type="button"
          onClick={onRunTriage}
          disabled={loading}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded px-4 py-3 text-sm font-semibold transition-colors disabled:opacity-60"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-ink)',
          }}
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          <span>{loading ? 'Running Safety Gate...' : 'Convert to Verified Actions'}</span>
        </button>
      </div>
    </section>
  );
});
