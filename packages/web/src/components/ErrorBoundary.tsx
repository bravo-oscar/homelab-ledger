import { Component, type ReactNode } from 'react';

type ErrorBoundaryProps = { children: ReactNode };
type ErrorBoundaryState = { error: Error | null };

// One render-time exception previously white-screened the whole app; this
// keeps the failure visible and recoverable instead.
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <main className="app">
      <section className="panel errorFallback" role="alert">
        <h2>Something broke in the UI</h2>
        <p className="muted">The ledger data is fine — this is a rendering error. Reload to recover; if it repeats, the error below is what to report.</p>
        <pre className="configPreview">{this.state.error.message}</pre>
        <button type="button" onClick={() => window.location.reload()}>Reload</button>
      </section>
    </main>;
  }
}
