import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetAndReload = () => {
    try {
      localStorage.removeItem('notch_prompter_settings');
      localStorage.removeItem('notch_prompter_active_script_id');
    } catch {
      // Ignore storage errors
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="h-screen w-screen flex items-center justify-center bg-white dark:bg-[#09090b] text-[#18181b] dark:text-[#f4f4f5] p-6 select-none">
        <div className="max-w-md w-full rounded-2xl bg-[#f5f6f8] dark:bg-[#151517] p-6 space-y-4 shadow-xl">
          <h1 className="text-base font-semibold">Something went wrong</h1>
          <p className="text-xs text-[#6b7280] dark:text-[#a1a1aa] leading-relaxed">
            Flow encountered an unexpected rendering error. Your scripts in local storage were not deleted.
          </p>
          <div className="text-[11px] font-mono bg-white dark:bg-[#1e1e22] rounded-xl p-3 text-red-600 dark:text-red-400 break-words">
            {this.state.message}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 py-2 px-3 rounded-xl bg-[#2563eb] hover:bg-[#1d4ed8] dark:bg-sky-500 dark:hover:bg-sky-400 text-white text-xs font-medium cursor-pointer transition-colors"
            >
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="py-2 px-3 rounded-xl bg-white dark:bg-[#232327] text-xs font-medium text-[#374151] dark:text-[#d4d4d8] hover:bg-[#eceef2] dark:hover:bg-[#2c2c31] cursor-pointer transition-colors"
            >
              Reset Settings
            </button>
          </div>
        </div>
      </div>
    );
  }
}
