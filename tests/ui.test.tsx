import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthGuard } from '../src/components/AuthGuard';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { LeadGuard } from '../src/components/LeadGuard';
import { saveTokens } from '../src/lib/auth';
import { Login } from '../src/pages/Login';
import { Home } from '../src/pages/Home';
import { Features } from '../src/pages/Features';

function renderWithProviders(ui: ReactElement, route = '/') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Login', () => {
  it('requires a mod token and associates labels with inputs', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText(/mod token/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/lead token/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('Mod token is required.');
  });

  it('stores tokens and navigates home', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<div>home-ok</div>} />
        </Routes>
      </MemoryRouter>,
    );
    await user.type(screen.getByLabelText(/mod token/i), ' secret ');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText('home-ok')).toBeInTheDocument();
    expect(localStorage.getItem('gaw_dash_mod_token')).toBe('secret');
  });

  it('shows a storage error when localStorage throws', async () => {
    const user = userEvent.setup();
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('blocked');
    };
    try {
      render(
        <MemoryRouter>
          <Login />
        </MemoryRouter>,
      );
      await user.type(screen.getByLabelText(/mod token/i), 'secret');
      await user.click(screen.getByRole('button', { name: /sign in/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/storage is blocked/i);
    } finally {
      Storage.prototype.setItem = original;
    }
  });
});

describe('guards', () => {
  it('redirects to login when no mod token is present', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route
            path="/"
            element={
              <AuthGuard>
                <div>secret-page</div>
              </AuthGuard>
            }
          />
          <Route path="/login" element={<div>login-page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('login-page')).toBeInTheDocument();
    expect(screen.queryByText('secret-page')).not.toBeInTheDocument();
  });

  it('shows a 403 panel without a lead token', () => {
    saveTokens({ mod: 'm' });
    render(
      <LeadGuard>
        <div>mods-page</div>
      </LeadGuard>,
    );
    expect(screen.getByText(/403/)).toBeInTheDocument();
    expect(screen.queryByText('mods-page')).not.toBeInTheDocument();
  });
});

describe('ErrorBoundary', () => {
  it('renders a recovery panel when a child throws', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Boom(): never {
      throw new Error('render boom');
    }
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('render boom');
    spy.mockRestore();
  });
});

describe('Home', () => {
  it('renders overview stats from a normalized summary', async () => {
    saveTokens({ mod: 'tok' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              health: { bindings: { D1: true, KV: true, R2: true, AI: true } },
              actions_24h: 12,
              firehose: { posts_24h: 3, comments_24h: 4, crawl_state: [] },
              modmail: { open_threads: 1, pending_enrichment: 2 },
              bot: { by_status: { polling: 2 }, open_polls: 1 },
              deathrow_armed: 0,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    renderWithProviders(<Home />);
    expect(await screen.findByText('Overview')).toBeInTheDocument();
    expect(await screen.findByText('12')).toBeInTheDocument();
  });

  it('does not crash on a partial summary payload', async () => {
    saveTokens({ mod: 'tok' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, data: { actions_24h: '7' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    renderWithProviders(<Home />);
    expect(await screen.findByText('7')).toBeInTheDocument();
    expect(screen.getByText('Overview')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/missing or invalid/i);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getAllByLabelText('unknown').length).toBeGreaterThan(0);
    expect(screen.getByText(/Last crawl tick:\s*unknown/)).toBeInTheDocument();
    expect(screen.queryByLabelText('down')).not.toBeInTheDocument();
  });

  it('shows an error and Retry when summary data is null', async () => {
    saveTokens({ mod: 'tok' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, data: null }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    renderWithProviders(<Home />);
    expect(await screen.findByText(/Failed to load dashboard summary/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });
});

describe('Features', () => {
  it('renders rows and opens a keyboard-accessible drawer', async () => {
    saveTokens({ mod: 'tok' });
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/dashboard/features/')) {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                feature: { id: 4, status: 'draft', summary_refined: 'Need dark mode' },
                polls: [],
                votes: [],
                decisions: [],
                ai_audit: { total_cost_cents: 0, call_count: 0 },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              rows: [
                {
                  id: 4,
                  proposer_name: 'mod',
                  summary_refined: 'Need dark mode',
                  status: 'draft',
                  iteration_count: 1,
                  created_at: 1_700_000_000,
                },
              ],
              total: 1,
              limit: 50,
              offset: 0,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );
    renderWithProviders(<Features />, '/features');
    expect(await screen.findByText('Need dark mode')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('survives a features payload whose rows field is not an array', async () => {
    saveTokens({ mod: 'tok' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, data: { rows: { id: 1 }, total: 0 } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    renderWithProviders(<Features />, '/features');
    expect(await screen.findByText('No features match your filter.')).toBeInTheDocument();
  });

  it('shows an error and Retry when features data is an array', async () => {
    saveTokens({ mod: 'tok' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    renderWithProviders(<Features />, '/features');
    expect(await screen.findByText(/Failed to load features/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText('No features match your filter.')).not.toBeInTheDocument();
  });
});
