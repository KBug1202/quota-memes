import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ITEMS } from '../data/defaultItems';
import { StudioApp } from '../studio/StudioApp';

describe('StudioApp (Native Settings UI)', () => {
  it('renders 7 tabs, 16 cutout PNG items, pinned top-right close button, and switches VI/EN & Dark mode', async () => {
    const user = userEvent.setup();
    render(<StudioApp />);

    await waitFor(() => {
      expect(screen.getByTestId('studio-close-btn')).toBeInTheDocument();
    });

    // All 16 default items render with zero dashed borders (including 4 new real-photo cutouts)
    expect(DEFAULT_ITEMS).toHaveLength(16);
    for (const item of DEFAULT_ITEMS) {
      expect(screen.getByTestId(`catalog-item-${item.id}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('catalog-item-brass-bullet')).toBeInTheDocument();
    expect(screen.getByTestId('catalog-item-rtx-5090')).toBeInTheDocument();
    expect(screen.getByTestId('catalog-item-mercedes-benz')).toBeInTheDocument();
    expect(screen.getByTestId('catalog-item-mi-hao-hao')).toBeInTheDocument();
    expect(document.querySelectorAll('.border-dashed')).toHaveLength(0);

    // Switch language VI -> EN
    await user.click(screen.getByTestId('studio-lang-toggle'));
    expect(screen.getByText('Settings · Quota Memes')).toBeInTheDocument();
    expect(screen.getAllByText('Vietnamese Pho Bowl').length).toBeGreaterThanOrEqual(2);

    // Switch Theme Light -> Dark
    await user.click(screen.getByTestId('studio-theme-toggle'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    // Open Customize & AI tab -> verify AI Prompt & Copy button
    await user.click(screen.getByRole('tab', { name: /Customize & AI/i }));
    expect(screen.getByTestId('copy-ai-prompt-btn')).toBeInTheDocument();
    expect(screen.getByTestId('ai-prompt-textarea')).toBeInTheDocument();

    // Open Sessions & Pricing tab -> verify Offline toggle, Per-CLI scope toggle, Pricing Source select, 4 manual price inputs, conversion preview & recalculate button
    await user.click(screen.getByRole('tab', { name: /Sessions & Pricing/i }));
    expect(screen.getByTestId('toggle-offline-pricing')).toBeInTheDocument();
    expect(screen.getByTestId('sessions-scope-per-cli')).toBeInTheDocument();
    expect(screen.getByTestId('sessions-scope-per-session')).toBeInTheDocument();
    expect(screen.getByTestId('pricing-source-select')).toBeInTheDocument();
    expect(screen.getByTestId('manual-price-in')).toBeInTheDocument();
    expect(screen.getByTestId('manual-price-cache-write')).toBeInTheDocument();
    expect(screen.getByTestId('manual-price-cache-read')).toBeInTheDocument();
    expect(screen.getByTestId('manual-price-out')).toBeInTheDocument();
    expect(screen.getByTestId('open-official-pricing-link')).toBeInTheDocument();
    expect(screen.getByTestId('model-conversion-preview')).toBeInTheDocument();
    expect(screen.getByTestId('recalculate-costs-btn')).toBeInTheDocument();

    // Open Summary tab -> defaults to Month view (daily-month-grid), metric toggle, Period switcher & recalculate button
    await user.click(screen.getByRole('tab', { name: /Summary/i }));
    expect(screen.getByTestId('daily-heatmap-panel')).toBeInTheDocument();
    expect(screen.getByTestId('daily-month-grid')).toBeInTheDocument();
    expect(screen.getByTestId('daily-metric-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('daily-metric-cost')).toBeInTheDocument();
    expect(screen.getByTestId('daily-hero-card')).toBeInTheDocument();
    expect(screen.getByTestId('daily-recalculate-btn')).toBeInTheDocument();
    expect(screen.getByTestId('quota-scope-per-cli')).toBeInTheDocument();
    expect(screen.getByTestId('quota-scope-per-session')).toBeInTheDocument();
    expect(screen.getByTestId('rain-scope-cli-window')).toBeInTheDocument();
    expect(screen.getByTestId('rain-scope-everywhere')).toBeInTheDocument();

    // Open Display tab -> verify Rain Display Scope controls also exist alongside Overlay Behavior
    await user.click(screen.getByRole('tab', { name: /Display/i }));
    expect(screen.getByTestId('display-rain-scope-cli-window')).toBeInTheDocument();
    expect(screen.getByTestId('display-rain-scope-everywhere')).toBeInTheDocument();
    await user.click(screen.getByTestId('display-rain-scope-everywhere'));
    await user.click(screen.getByRole('tab', { name: /Summary/i }));

    // Switch heatmap metric to Cost / Item and switch period to Year -> 53-week heatmap + 12-month breakdown
    await user.click(screen.getByTestId('daily-metric-cost'));
    await user.click(screen.getByTestId('daily-period-year'));
    expect(screen.getByTestId('daily-year-heatmap')).toBeInTheDocument();
    expect(screen.getByTestId('daily-year-months-grid')).toBeInTheDocument();
    // Switch back to Month
    await user.click(screen.getByTestId('daily-period-month'));
    expect(screen.getByTestId('daily-month-grid')).toBeInTheDocument();

    // Open Audio tab -> verify 4 built-in Sound Bundles, 4 isolated channels, custom bundle creation & silent fallback
    await user.click(screen.getByRole('tab', { name: /Audio/i }));
    expect(screen.getByTestId('sound-bundle-water')).toBeInTheDocument();
    expect(screen.getByTestId('sound-bundle-wood-paper')).toBeInTheDocument();
    expect(screen.getByTestId('sound-bundle-arcade-8bit')).toBeInTheDocument();
    expect(screen.getByTestId('sound-bundle-minimal')).toBeInTheDocument();
    expect(screen.getByTestId('preview-sound-bundle-btn')).toBeInTheDocument();
    expect(screen.getByTestId('bundle-channel-ui')).toBeInTheDocument();
    expect(screen.getByTestId('bundle-channel-progress')).toBeInTheDocument();
    expect(screen.getByTestId('bundle-channel-stamp')).toBeInTheDocument();
    expect(screen.getByTestId('bundle-channel-bounce')).toBeInTheDocument();

    // Create custom bundle -> verify silent fallback default -> switch back to water
    await user.type(screen.getByTestId('new-sound-bundle-input'), 'Rainy Night');
    await user.click(screen.getByTestId('create-sound-bundle-btn'));
    const fallbackSelect = screen.getByTestId('custom-bundle-fallback-select') as HTMLSelectElement;
    expect(fallbackSelect.value).toBe('silent');

    await user.click(screen.getByTestId('sound-bundle-water'));
    expect(screen.queryByTestId('custom-bundle-fallback-select')).not.toBeInTheDocument();

    // Open Policy tab -> verify concise policy panel, offline toggle & network transparency rows
    await user.click(screen.getByRole('tab', { name: /Policy/i }));
    expect(screen.getByTestId('policy-tab-panel')).toBeInTheDocument();
    expect(screen.getByTestId('policy-toggle-offline')).toBeInTheDocument();
    expect(screen.getByTestId('policy-network-row-0')).toBeInTheDocument();
    expect(screen.getByTestId('policy-network-row-3')).toBeInTheDocument();
    expect(screen.queryByText(/One-Click Offline Kill Switch/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/100% Local-First/i)).not.toBeInTheDocument();

    // Verify bidirectional external update pushes into StudioApp cleanly (including hiddenIcons)
    await new Promise((r) => setTimeout(r, 380));
    act(() => {
      window.__quotaStudioExternalUpdate?.({
        overlayRunning: true,
        config: {
          theme: 'light',
          language: 'vi',
          hiddenIcons: { 'agy:test-1': 'kitty · agy' },
        } as never,
      });
    });
    expect(document.documentElement.getAttribute('data-theme')).toBeNull();
    expect(screen.getByText('Cài đặt · Xưởng Quota')).toBeInTheDocument();

    // Open Display tab -> verify hidden icon shows up and can be restored individually
    await user.click(screen.getByRole('tab', { name: /Hiển thị/i }));
    expect(screen.getByTestId('hidden-icons-panel')).toBeInTheDocument();
    const restoreBtn = screen.getByTestId('restore-icon-agy:test-1');
    expect(restoreBtn).toBeInTheDocument();
    await user.click(restoreBtn);
    expect(screen.queryByTestId('restore-icon-agy:test-1')).not.toBeInTheDocument();
  });

  it('places Daily immediately next to Items, provides quick-open buttons, and normalizes Rust dailyHistory fields', async () => {
    const user = userEvent.setup();
    render(<StudioApp />);

    await waitFor(() => {
      expect(screen.getByTestId('studio-tab-items')).toBeInTheDocument();
    });

    // Verify Daily tab is placed immediately next to Items (index 0 = items, index 1 = daily)
    const allTabs = screen.getAllByRole('tab');
    expect(allTabs[0]).toHaveAttribute('data-testid', 'studio-tab-items');
    expect(allTabs[1]).toHaveAttribute('data-testid', 'studio-tab-daily');

    // Quick-open Daily directly from the Items Active Bar
    await user.click(screen.getByTestId('items-open-daily-btn'));
    expect(screen.getByTestId('daily-heatmap-panel')).toBeInTheDocument();

    // Switch back to Items, then open Daily from the sticky header button
    await user.click(screen.getByTestId('studio-tab-items'));
    expect(screen.queryByTestId('daily-heatmap-panel')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('studio-header-daily-btn'));
    expect(screen.getByTestId('daily-heatmap-panel')).toBeInTheDocument();

    // Push a real Rust-serialized daily-history.json payload (totalSpentUSD, turnCount, byApp)
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    act(() => {
      window.__quotaStudioExternalUpdate?.({
        dailyHistory: {
          days: {
            [todayKey]: {
              date: todayKey,
              totalSpentUSD: 0.4,
              totalTokens: 795445,
              inputTokens: 74640,
              cacheWriteTokens: 0,
              cacheReadTokens: 716242,
              outputTokens: 4563,
              thinkingTokens: 0,
              turnCount: 9,
              byApp: {
                'antigravity-cli': {
                  totalSpentUSD: 0.4,
                  totalTokens: 795445,
                  turnCount: 9,
                },
              },
              byModel: {
                'gemini-4-neon-xhigh': {
                  totalSpentUSD: 0.4,
                  totalTokens: 795445,
                  turnCount: 9,
                },
              },
            },
          },
          lastActiveDate: todayKey,
        } as never,
      });
    });

    // Verify Hero Card, 4-column token cost strip & breakdown show real normalized USD cost, turn count, and Antigravity CLI
    const heroCard = screen.getByTestId('daily-hero-card');
    expect(heroCard).toHaveTextContent('$0.40');
    expect(heroCard).toHaveTextContent('9 lượt');
    expect(heroCard).toHaveTextContent('Antigravity CLI');
    expect(heroCard).toHaveTextContent('gemini-4-neon-xhigh');
    expect(screen.getByTestId('daily-token-cost-strip')).toBeInTheDocument();
    expect(screen.getByTestId('daily-cost-card-input')).toBeInTheDocument();
    expect(screen.getByTestId('daily-cost-card-cache-read')).toBeInTheDocument();
    expect(screen.getByTestId('daily-cost-card-cache-write')).toBeInTheDocument();
    expect(screen.getByTestId('daily-cost-card-output')).toBeInTheDocument();

    // Switch metric to Cost / Item -> today's heatmap cell in Month grid must have non-zero cost heat color
    await user.click(screen.getByTestId('daily-metric-cost'));
    const todayCell = screen.getByTestId(`heatmap-cell-${todayKey}`);
    expect(todayCell.style.backgroundColor).toBe('var(--heat-cost-4)');

    // Clicking a day cell pins that day and shows the return-to-full-month button; clicking it returns to Month view
    await user.click(todayCell);
    const clearDayBtn = screen.getByTestId('daily-clear-day-filter');
    expect(clearDayBtn).toBeInTheDocument();
    await user.click(clearDayBtn);
    expect(screen.queryByTestId('daily-clear-day-filter')).not.toBeInTheDocument();

    // Switching to Year shows 12-month cards; clicking current month drills back to Month view
    await user.click(screen.getByTestId('daily-period-year'));
    expect(screen.getByTestId('daily-year-months-grid')).toBeInTheDocument();
    const curMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    await user.click(screen.getByTestId(`year-month-card-${curMonthKey}`));
    expect(screen.getByTestId('daily-month-grid')).toBeInTheDocument();

    // Verify default 30s token poll interval buttons & 1h Daily refresh interval button work
    expect(screen.getByTestId('token-poll-interval-5')).toBeInTheDocument();
    expect(screen.getByTestId('token-poll-interval-15')).toBeInTheDocument();
    expect(screen.getByTestId('token-poll-interval-30')).toBeInTheDocument();
    expect(screen.getByTestId('token-poll-interval-60')).toBeInTheDocument();
    expect(screen.getByTestId('token-poll-interval-300')).toBeInTheDocument();
    await user.click(screen.getByTestId('token-poll-interval-60'));

    expect(screen.getByTestId('daily-refresh-interval-60')).toBeInTheDocument();
    await user.click(screen.getByTestId('daily-refresh-btn'));

    // Regression: external state updates while on Daily tab must NEVER invoke scrollIntoView
    const scrollSpy = vi.fn();
    const origScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollSpy;
    try {
      act(() => {
        window.__quotaStudioExternalUpdate?.({
          state: {
            accumulatedUSD: 0.5,
            sessionCount: 5,
            totalSpentUSD: 11.5,
            totalInputTokens: 1000,
            totalCacheWriteTokens: 0,
            totalCacheReadTokens: 0,
            totalOutputTokens: 500,
            totalThinkingTokens: 0,
            cursors: {},
            pendingTurn: null,
            recentTurns: [],
            sessions: {},
            cliPools: {},
            windowToSession: {},
            lastQuotaSnapshot: null,
            updatedAt: new Date().toISOString(),
          },
        });
      });
      expect(scrollSpy).not.toHaveBeenCalled();
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it('filters catalog items by name (Vietnamese without diacritics & English) and clears cleanly', async () => {
    const user = userEvent.setup();
    render(<StudioApp />);

    await waitFor(() => {
      expect(screen.getByTestId('catalog-search-input')).toBeInTheDocument();
    });

    // Category filter tabs are removed; single gold +custom button is rendered
    expect(screen.queryByRole('tab', { name: /Tech & Military|Công nghệ/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Gaming & Currency|Game/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Food|Đồ ăn/i })).not.toBeInTheDocument();
    const customBtn = screen.getByTestId('open-custom-item-modal');
    expect(customBtn).toBeInTheDocument();
    expect(customBtn).toHaveTextContent('+custom');

    const searchInput = screen.getByTestId('catalog-search-input');

    // Vietnamese without diacritics: "pho" matches Tô Phở Việt
    await user.type(searchInput, 'pho');
    expect(screen.getByTestId('catalog-item-pho-viet')).toBeInTheDocument();
    expect(screen.queryByTestId('catalog-item-rtx-5090')).not.toBeInTheDocument();

    // Clear button restores all 16 items
    await user.click(screen.getByTestId('catalog-search-clear'));
    expect(screen.getByTestId('catalog-item-rtx-5090')).toBeInTheDocument();
    expect(screen.getByTestId('catalog-item-pho-viet')).toBeInTheDocument();

    // Multi-word English query
    await user.type(searchInput, 'rtx 5090');
    expect(screen.getByTestId('catalog-item-rtx-5090')).toBeInTheDocument();
    expect(screen.queryByTestId('catalog-item-pho-viet')).not.toBeInTheDocument();

    // Non-matching query shows reset button, clicking resets list
    await user.clear(searchInput);
    await user.type(searchInput, 'khong-ton-tai-xyz');
    const resetBtn = screen.getByTestId('catalog-search-reset-btn');
    expect(resetBtn).toBeInTheDocument();
    await user.click(resetBtn);
    expect(screen.getByTestId('catalog-item-pho-viet')).toBeInTheDocument();
    expect(screen.getByTestId('catalog-item-rtx-5090')).toBeInTheDocument();
  });

  it('shows close confirmation modal when overlay is running and handles remember + quitAll', async () => {
    const user = userEvent.setup();
    render(<StudioApp />);

    await waitFor(() => {
      expect(screen.getByTestId('studio-close-btn')).toBeInTheDocument();
    });

    // Turn overlay ON (fallback bridge sets overlayRunning=true)
    await user.click(screen.getByTestId('studio-overlay-toggle'));

    // Click close button -> modal opens instead of closing immediately
    await user.click(screen.getByTestId('studio-close-btn'));
    expect(screen.getByTestId('studio-close-modal')).toBeInTheDocument();

    // Check remember + click Quit everything
    await user.click(screen.getByTestId('studio-close-remember-checkbox'));
    await user.click(screen.getByTestId('studio-quit-all-btn'));

    await waitFor(() => {
      expect(screen.queryByTestId('studio-close-modal')).not.toBeInTheDocument();
    });
  });

  it('closes Studio directly without modal when overlay is off', async () => {
    const user = userEvent.setup();
    render(<StudioApp />);

    await waitFor(() => {
      expect(screen.getByTestId('studio-close-btn')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('studio-close-btn'));
    expect(screen.queryByTestId('studio-close-modal')).not.toBeInTheDocument();
  });
});
