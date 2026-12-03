import React from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { NeonButton } from "../ui/NeonButton";
import { resetFailedLazyLoads } from "../../lib/lazyWithRetry";
import { forceHardReload } from "../../utils/hardReload";

export interface PageLoadingFallbackProps {
  message?: string;
}

/**
 * Inline route transition fallback rendered inside Suspense so slow networks
 * never show a blank page while lazy chunks download.
 */
export const PageLoadingFallback: React.FC<PageLoadingFallbackProps> = ({
  message = "Memuat halaman...",
}) => {
  return (
    <div
      className="min-h-[60vh] w-full flex flex-col items-center justify-center gap-3 p-6 text-neutral-600 dark:text-neutral-400"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-7 w-7 animate-spin text-emerald-600 dark:text-emerald-400" />
      <p className="text-xs font-medium tracking-wide">{message}</p>
    </div>
  );
};

interface RouteErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  retryKey: number;
}

function isChunkOrNetworkError(error: Error | null): boolean {
  const msg = String(error?.message || error || "").toLowerCase();
  return (
    msg.includes("dynamically imported module") ||
    msg.includes("loading chunk") ||
    msg.includes("chunkloaderror") ||
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("importing a module script failed")
  );
}

/**
 * Catches lazy chunk fetch failures (flaky network / stale deployment hashes)
 * and runtime render errors so route navigation never collapses into a white screen.
 */
export class RouteErrorBoundary extends React.Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  constructor(props: RouteErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      retryKey: 0,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<RouteErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error("[RouteErrorBoundary] Gagal memuat/merender halaman:", error, info);
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      resetFailedLazyLoads();
      this.setState({ hasError: false, error: null });
    }
  }

  handleRetry = (): void => {
    resetFailedLazyLoads();
    this.setState((prev) => ({
      hasError: false,
      error: null,
      retryKey: prev.retryKey + 1,
    }));
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      const isNetworkIssue = isChunkOrNetworkError(this.state.error);
      return (
        <div className="min-h-[60vh] w-full flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 shadow-sm text-center space-y-4">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                {isNetworkIssue ? "Koneksi Terganggu Saat Memuat Halaman" : "Halaman Gagal Ditampilkan"}
              </h2>
              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                {isNetworkIssue
                  ? "Berkas halaman gagal diunduh karena jaringan tidak stabil atau ada pembaruan aplikasi di server. Periksa koneksi lalu coba muat ulang."
                  : "Terjadi gangguan sementara saat membuka halaman ini. Silakan coba lagi atau muat ulang browser."}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <NeonButton variant="primary" size="sm" onClick={this.handleRetry}>
                <RefreshCw className="h-3.5 w-3.5" />
                Coba Lagi
              </NeonButton>
              <NeonButton variant="secondary" size="sm" onClick={() => void forceHardReload()}>
                Muat Ulang Penuh
              </NeonButton>
            </div>
          </div>
        </div>
      );
    }

    return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
  }
}
