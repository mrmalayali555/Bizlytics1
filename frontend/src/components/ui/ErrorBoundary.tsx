import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  compact?: boolean;
  title?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const msg = error instanceof Error ? error.message : String(error || 'Unexpected UI error');
    return { hasError: true, errorMessage: msg };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    if (typeof console !== 'undefined') {
      console.error('[Bizlytics ErrorBoundary]', error, info.componentStack);
    }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.compact) {
      return (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning-soft/40 px-3 py-2 text-[12px] text-on-surface"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <AlertTriangle className="h-4 w-4 text-warning shrink-0" />
            <span>{this.props.title || 'This AI panel encountered a temporary formatting issue.'}</span>
          </span>
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-white px-2.5 py-1 text-[11px] font-semibold text-primary hover:border-accent"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Retry</span>
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="mx-auto my-8 max-w-lg rounded-2xl border border-border bg-surface-card p-6 shadow-sm space-y-3"
      >
        <div className="flex items-center gap-2 text-warning font-semibold text-[15px]">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>{this.props.title || 'Something went wrong while rendering this screen'}</span>
        </div>
        <p className="text-[12px] text-text-secondary break-words">
          {this.state.errorMessage || 'A runtime formatting error occurred. Your store data is safe.'}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-accent"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Recover View</span>
          </button>
          <a
            href="/overview"
            className="inline-flex items-center rounded-lg border border-border bg-surface px-3.5 py-2 text-[12px] font-semibold text-on-surface hover:border-accent"
          >
            Back to Overview
          </a>
        </div>
      </div>
    );
  }
}
