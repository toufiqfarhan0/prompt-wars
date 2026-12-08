// @vitest-environment jsdom
import axe from 'axe-core';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Relay UI Accessibility & Interactive Flows', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders workbench, supports keyboard tab navigation and settings modal, and passes axe-core WCAG rules', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/health')) {
          return new Response(JSON.stringify({ status: 'ok', geminiConfigured: false }), {
            status: 200,
          });
        }
        // Simulate offline static deployment (network disconnect triggers local core)
        throw new TypeError('Failed to fetch');
      })
    );

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<App />);
      await new Promise((r) => setTimeout(r, 60));
    });

    expect(container.textContent).toContain('Unstructured Intake Bench');
    expect(container.textContent).toContain('P1 CRITICAL');

    // Switch handoff tabs with keyboard ArrowRight and inspect FHIR panel
    const scriptTab = container.querySelector<HTMLButtonElement>('#tab-script');
    expect(scriptTab).not.toBeNull();
    await act(async () => {
      scriptTab?.focus();
      scriptTab?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    const fhirTab = container.querySelector<HTMLButtonElement>('#tab-fhir');
    expect(fhirTab?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(fhirTab);
    expect(container.querySelector('pre')?.getAttribute('tabindex')).toBe('0');

    // Toggle first action checkbox
    const firstCheckbox = container.querySelector<HTMLButtonElement>('[role="checkbox"]');
    expect(firstCheckbox?.getAttribute('aria-checked')).toBe('false');
    await act(async () => {
      firstCheckbox?.click();
    });
    expect(firstCheckbox?.getAttribute('aria-checked')).toBe('true');

    // Open and close Gemini Key settings dialog via Escape
    const keyButton = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Gemini Key')
    );
    await act(async () => {
      keyButton?.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    const results = await axe.run(container, {
      rules: {
        // jsdom does not compute layout/color contrast; contrast verified via design tokens & Playwright
        'color-contrast': { enabled: false },
      },
    });
    expect(results.violations).toEqual([]);

    act(() => {
      root.unmount();
    });
  });
});
