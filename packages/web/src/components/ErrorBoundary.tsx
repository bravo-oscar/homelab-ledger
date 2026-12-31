import { Component, type ReactNode } from 'react';

type ErrorBoundaryProps = { children: ReactNode; inline?: boolean };
type ErrorBoundaryState = { error: Error | null };

// One render-time exception previously white-screened the whole app; this keeps
// the failure visible and recoverable instead. The top-level boundary (inline
// omitted) renders its own shell; a per-view boundary (inline) renders only a
// panel, so the nav/header survive a single view's crash and switching views —
// which remounts the keyed boundary — recovers without a reload.
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    const fallback = <section className="panel errorFallback" role="alert">
      <h2>Something broke in the UI</h2>
      <p className="muted">The ledger data is fine — this is a rendering error. {this.props.inline ? 'Switch to another view, or reload.' : 'Reload to recover.'} If it repeats, the error below is what to report.</p>
      <pre className="configPreview">{this.state.error.message}</pre>
      <button type="button" onClick={() => window.location.reload()}>Reload</button>
    </section>;
    return this.props.inline ? fallback : <main className="app">{fallback}</main>;
  }
}
