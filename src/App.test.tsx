// @vitest-environment jsdom
import axe from 'axe-core';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Relay UI Accessibility & Rendering', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders workbench with zero axe-core WCAG accessibility violations', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/health')) {
          return new Response(JSON.stringify({ status: 'ok', geminiConfigured: false }), {
            status: 200,
          });
        }
        return new Response(null, { status: 503 });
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

    const results = await axe.run(container, {
      rules: {
        // jsdom does not compute layout/color contrast; tested via tokens & Playwright
        'color-contrast': { enabled: false },
      },
    });
    expect(results.violations).toEqual([]);

    act(() => {
      root.unmount();
    });
  });
});
