import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarketplaceConnection } from '../../features/marketplace/types';

let mockConnection: MarketplaceConnection | undefined;

vi.mock('../../features/marketplace/useMarketplaceSync', () => ({
  useMarketplaceConnection: () => ({
    data: mockConnection,
    isLoading: false,
  }),
}));

vi.mock('../../features/invoices/api', () => ({
  fetchCompanyProfile: vi.fn(),
}));

vi.mock('../../features/marketplace/api', () => ({
  disconnectMarketplace: vi.fn(),
  fetchMarketplaceDefaults: vi.fn(),
  fetchMarketplaceMeta: vi.fn(),
  registerConnection: vi.fn(),
  rotateCredential: vi.fn(),
  updateConnection: vi.fn(),
}));

import MarketplaceSettingsPage, {
  buildConnectionSettingsPayload,
  seedConnectionSettings,
} from './MarketplaceSettingsPage';

const connectedSeller = (
  overrides: Partial<MarketplaceConnection> = {},
): MarketplaceConnection => ({
  status: 'connected',
  base_url: 'https://hub.example.test',
  remote_seller_id: 'sel_42',
  credential_prefix: 'mk_live_',
  gstin: '27AAAAA0000A1Z5',
  legal_name: 'Acme Traders',
  last_sync_at: '2026-12-11T10:00:00Z',
  last_sync_error: null,
  auto_accept: true,
  auto_accept_max_amount: '5000.00',
  auto_post: false,
  ...overrides,
});

function renderPage() {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MarketplaceSettingsPage />
    </QueryClientProvider>,
  );
}

describe('MarketplaceSettingsPage (issue 1701)', () => {
  beforeEach(() => {
    mockConnection = connectedSeller();
  });

  it('shows remote_seller_id and the saved auto-accept limit', () => {
    const html = renderPage();
    expect(html).toContain('<dt>Seller ID</dt><dd>sel_42</dd>');
    expect(html).toContain('id="marketplace-auto-accept-cap"');
    expect(html).toContain('value="5000.00"');
  });

  it('seeds from remote_seller_id once and sends the saved limit back on Save', () => {
    const conn = connectedSeller({ remote_seller_id: 'sel_99', auto_accept_max_amount: '5000.00' });

    const seed = seedConnectionSettings(conn, undefined);
    expect(seed).toEqual({
      seededFor: 'sel_99',
      autoAccept: true,
      autoAcceptCap: '5000.00',
      autoPost: false,
      baseUrl: 'https://hub.example.test',
    });

    // Subsequent 60s poll with the same remote_seller_id must not re-seed.
    expect(seedConnectionSettings(conn, seed!.seededFor)).toBeNull();

    // Pressing Save sends the seeded limit back unchanged.
    expect(
      buildConnectionSettingsPayload({
        autoAccept: seed!.autoAccept,
        autoAcceptCap: seed!.autoAcceptCap,
        autoPost: seed!.autoPost,
      }),
    ).toEqual({
      auto_accept: true,
      auto_accept_max_amount: '5000.00',
      auto_post: false,
    });

    // Clearing the field explicitly sends null so the backend removes the cap.
    expect(
      buildConnectionSettingsPayload({
        autoAccept: true,
        autoAcceptCap: '   ',
        autoPost: false,
      }),
    ).toEqual({
      auto_accept: true,
      auto_accept_max_amount: null,
      auto_post: false,
    });
  });
});
