import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Catches render crashes (malformed data, unexpected nulls) so the shell stays usable. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Dashboard render error', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center p-4">
          <div className="w-full max-w-md rounded border border-red-200 bg-white p-6">
            <h1 className="text-lg font-semibold text-ink">Something went wrong</h1>
            <p className="mt-2 text-sm text-muted">
              The dashboard hit an unexpected error while rendering. You can retry or return to login.
            </p>
            <p className="mt-3 break-words text-xs text-red-700" role="alert">
              {this.state.error.message}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="rounded bg-ink px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
                onClick={() => this.setState({ error: null })}
              >
                Retry
              </button>
              <a
                href="/login"
                className="rounded border border-slate-300 px-3 py-1.5 text-sm text-ink hover:bg-slate-50"
              >
                Login
              </a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
