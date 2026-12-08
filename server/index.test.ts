import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { PRESET_SCENARIOS } from '../src/core/scenarios.js';
import { createApp } from './index.js';

describe('Relay Express API & Security Layer', () => {
  const app = createApp();

  it('returns security headers and health status on GET /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('returns 4 preset societal scenarios on GET /api/scenarios', async () => {
    const res = await request(app).get('/api/scenarios');
    expect(res.status).toBe(200);
    expect(res.body.scenarios).toHaveLength(4);
  });

  it('rejects empty signal payload with 400 EMPTY_SIGNAL_BUNDLE', async () => {
    const res = await request(app).post('/api/triage').send({
      rawText: '',
      voiceTranscript: '',
      telemetryFeed: '',
      attachments: [],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('EMPTY_SIGNAL_BUNDLE');
  });

  it('rejects unsupported attachment MIME types with 400 INVALID_REQUEST', async () => {
    const res = await request(app).post('/api/triage').send({
      rawText: 'Test signal',
      attachments: [
        {
          id: 'bad-1',
          name: 'malware.exe',
          mimeType: 'application/x-msdownload',
          sizeBytes: 100,
          kind: 'document',
        },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_REQUEST');
  });

  it('processes ER Cardiac & Allergy Stack end-to-end and returns P1 safety block + FHIR + CAP', async () => {
    const scenario = PRESET_SCENARIOS[0];
    const res = await request(app).post('/api/triage').send(scenario.bundle);
    expect(res.status).toBe(200);
    expect(res.body.result.severity).toBe('P1_CRITICAL');
    expect(res.body.result.safetyStatus).toBe('CONTRADICTION_DETECTED');
    expect(res.body.result.metrics.blockedCount).toBeGreaterThan(0);
    expect(res.body.payloads.fhirBundle.resourceType).toBe('Bundle');
    expect(res.body.payloads.capXml).toContain('oasis:names:tc:emergency:cap:1.2');
  });
});
