import { createHash } from 'node:crypto';
import type { CompiledSystemPayloads, SignalBundle, VerificationResult } from '../src/core/types.js';

export interface CachedTriagePayload {
  readonly result: VerificationResult;
  readonly payloads: CompiledSystemPayloads;
  readonly fallbackReason?: string;
}

export interface TriageCacheEntry<T> {
  readonly value: T;
  readonly expiresAt: number;
}

export interface TriageCacheOptions {
  readonly maxEntries?: number;
  readonly ttlMs?: number;
  readonly now?: () => number;
}

export interface TriageCacheKeyInput {
  readonly bundle: SignalBundle;
  readonly hasApiKey: boolean;
  readonly apiKeyFingerprint: string;
  readonly modelId: string;
}

/**
 * Produces a short, non-reversible SHA-256 fingerprint for an API key
 * so per-key cache isolation never stores raw credentials in memory keys.
 */
export function fingerprintSecret(secret: string | undefined): string {
  if (!secret) {
    return 'none';
  }
  return createHash('sha256').update(secret).digest('hex').slice(0, 12);
}

/**
 * Computes a deterministic SHA-256 cache key incrementally across signal inputs,
 * attachments, credential fingerprint, and active model identifier.
 */
export function buildTriageCacheKey(input: TriageCacheKeyInput): string {
  const hash = createHash('sha256');
  hash.update(input.bundle.rawText);
  hash.update('\0');
  hash.update(input.bundle.voiceTranscript);
  hash.update('\0');
  hash.update(input.bundle.telemetryFeed);
  hash.update('\0');
  hash.update(input.bundle.scenarioId ?? '');
  hash.update('\0');

  for (const att of input.bundle.attachments) {
    hash.update(att.id);
    hash.update('|');
    hash.update(att.name);
    hash.update('|');
    hash.update(att.mimeType);
    hash.update('|');
    hash.update(String(att.sizeBytes));
    hash.update('|');
    hash.update(att.kind);
    hash.update('|');
    hash.update(att.extractedText ?? '');
    hash.update('|');
    hash.update(att.base64Data ?? '');
    hash.update('\0');
  }

  hash.update(input.hasApiKey ? 'key:1' : 'key:0');
  hash.update('|');
  hash.update(input.apiKeyFingerprint);
  hash.update('|');
  hash.update(input.modelId);
  return hash.digest('hex');
}

/**
 * Bounded LRU cache with per-entry TTL expiration for compiled triage responses.
 * Uses Map insertion-order tracking for O(1) get, set, and eviction operations.
 */
export class TriageResponseCache<T> {
  private readonly store = new Map<string, TriageCacheEntry<T>>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(options: TriageCacheOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? 100);
    this.ttlMs = Math.max(1, options.ttlMs ?? 300_000);
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Returns a cached entry if present and unexpired, promoting it to most-recently-used.
   */
  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      return undefined;
    }

    if (this.now() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }

    // Re-insert to refresh LRU recency in O(1)
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  /**
   * Stores an entry under key with TTL expiration, evicting the oldest entry if full.
   */
  set(key: string, value: T): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, {
      value,
      expiresAt: this.now() + this.ttlMs,
    });
  }

  /**
   * Returns the current number of stored cache entries.
   */
  get size(): number {
    return this.store.size;
  }

  /**
   * Removes all cached entries.
   */
  clear(): void {
    this.store.clear();
  }
}
