import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { OAuthAuthorizationRequest } from '../../features/oauth/types';

function makeRequest(overrides: Partial<OAuthAuthorizationRequest> = {}): OAuthAuthorizationRequest {
  return {
    client_name: 'Claude',
    client_uri_host: 'claude.ai',
    redirect_uri_host: 'claude.ai',
    default_company_id: 2,
    scopes: [{ scope: 'invoicing:read', description: null }],
    companies: [
      { id: 1, name: 'Anil Traders' },
      { id: 2, name: 'Zoya Sweets' },
    ],
    ...overrides,
  };
}

type ReactNodeLike = { type?: unknown; props?: Record<string, unknown> };

function collectElements(node: unknown, out: ReactNodeLike[] = []): ReactNodeLike[] {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectElements(item, out);
    return out;
  }
  const el = node as ReactNodeLike;
  out.push(el);
  if (el.props?.children) collectElements(el.props.children, out);
  return out;
}

async function renderConsent(request: OAuthAuthorizationRequest, selectedCompanyId = '', directCall = false) {
  vi.resetModules();
  const submitDecision = vi.fn(async () => ({ redirect_to: 'https://claude.ai/cb?code=1' }));

  vi.doMock('../../features/oauth/api', () => ({
    fetchAuthorizationRequest: vi.fn(),
    isExpiredAuthorizationRequest: () => false,
    submitAuthorizationDecision: submitDecision,
  }));

  vi.doMock('@tanstack/react-query', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@tanstack/react-query')>();
    return {
      ...actual,
      useQuery: () => ({ data: request, isLoading: false, error: null, refetch: vi.fn() }),
      useMutation: (opts: { mutationFn: (approve: boolean) => Promise<unknown> }) => ({
        isPending: false,
        mutate: (approve: boolean) => { void opts.mutationFn(approve); },
      }),
    };
  });

  if (directCall) {
    vi.doMock('react-router-dom', async (importOriginal) => {
      const actual = await importOriginal<typeof import('react-router-dom')>();
      return {
        ...actual,
        useSearchParams: () => [new URLSearchParams('request_id=req-1'), vi.fn()],
      };
    });
  }

  vi.doMock('react', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react')>();
    let stateIdx = 0;
    return {
      ...actual,
      ...(directCall
        ? {
            useEffect: vi.fn(),
            useMemo: <T,>(fn: () => T) => fn(),
          }
        : {}),
      useState: (initial: unknown) => {
        stateIdx += 1;
        if (stateIdx === 1) return [selectedCompanyId, vi.fn()];
        if (directCall) return [initial, vi.fn()];
        return actual.useState(initial as never);
      },
    };
  });

  const { default: OAuthConsentPage } = await import('./OAuthConsentPage');
  if (directCall) {
    const tree = OAuthConsentPage();
    return { html: '', tree, submitDecision };
  }

  const html = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/oauth/consent?request_id=req-1']}>
        <OAuthConsentPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { html, tree: null, submitDecision };
}

describe('OAuthConsentPage company preselect and heading (issue 1471)', () => {
  it('preselects default_company_id, names it in the heading, and places the picker before Codes will be sent to', async () => {
    const { html } = await renderConsent(makeRequest({ default_company_id: 2 }));
    expect(html).toContain('Allow Claude to use Zoya Sweets&#x27;s books?');
    expect(html).toContain('<option value="2" selected="">Zoya Sweets</option>');
    expect(html).toContain('This is the company you have open now. You can pick another one. The connection works for this company only.');
    expect(html).not.toContain('oauth-consent__company--other');
    expect(html.indexOf('id="oauth-company"')).toBeLessThan(html.indexOf('Codes will be sent to'));
  });

  it('falls back to the first company when default_company_id is missing or not in companies', async () => {
    const missing = await renderConsent(makeRequest({ default_company_id: undefined }));
    expect(missing.html).toContain('Allow Claude to use Anil Traders&#x27;s books?');
    expect(missing.html).toContain('<option value="1" selected="">Anil Traders</option>');

    const unoffered = await renderConsent(makeRequest({ default_company_id: 999 }));
    expect(unoffered.html).toContain('Allow Claude to use Anil Traders&#x27;s books?');
    expect(unoffered.html).toContain('<option value="1" selected="">Anil Traders</option>');
  });

  it('updates heading and switches to the amber warning style when another company is selected', async () => {
    const { html } = await renderConsent(makeRequest({ default_company_id: 2 }), '1');
    expect(html).toContain('Allow Claude to use Anil Traders&#x27;s books?');
    expect(html).toContain('oauth-consent__company--other');
    expect(html).toContain('This is not the company you have open now. The connection works for this company only.');
  });

  it('shows the picker and company name in the heading when there is only one company', async () => {
    const { html } = await renderConsent(
      makeRequest({
        default_company_id: 5,
        companies: [{ id: 5, name: 'Single Co' }],
      }),
    );
    expect(html).toContain('Allow Claude to use Single Co&#x27;s books?');
    expect(html).toContain('id="oauth-company"');
  });

  it('falls back to Company #id when a company has no name', async () => {
    const { html } = await renderConsent(
      makeRequest({
        default_company_id: 7,
        companies: [{ id: 7, name: '' }],
      }),
    );
    expect(html).toContain('Allow Claude to use Company #7&#x27;s books?');
  });

  it('submits the company shown in the heading when approving', async () => {
    const { tree, submitDecision } = await renderConsent(makeRequest({ default_company_id: 2 }), '1', true);
    const approveBtn = collectElements(tree).find(
      (el) => el.type === 'button' && String(el.props?.children).includes('Approve access'),
    );
    expect(approveBtn).toBeDefined();
    (approveBtn!.props!.onClick as () => void)();
    expect(submitDecision).toHaveBeenCalledWith({
      requestId: 'req-1',
      approve: true,
      companyId: 1,
    });
  });
});
