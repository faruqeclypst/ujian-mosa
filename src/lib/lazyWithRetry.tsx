import React, { type ComponentType } from "react";

const failedLazyResetters = new Set<() => void>();

/**
 * Clears cached React.lazy failure states so routes whose chunk fetch failed
 * during a network blip can be fetched cleanly without a full browser reload.
 */
export function resetFailedLazyLoads(): void {
  failedLazyResetters.forEach((reset) => {
    try {
      reset();
    } catch {
      // Ignore individual reset errors
    }
  });
}

function isRetryableNetworkError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || "").toLowerCase();
  return (
    msg.includes("fetch") ||
    msg.includes("chunk") ||
    msg.includes("loading") ||
    msg.includes("network") ||
    msg.includes("import") ||
    msg.includes("dynamically") ||
    msg.includes("timeout")
  );
}

/**
 * Wraps React.lazy with automatic retries on transient network errors and a
 * reset hook so RouteErrorBoundary recovery can re-trigger dynamic imports cleanly.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  maxRetries = 3
): ComponentType<React.ComponentProps<T>> {
  let hasFailed = false;

  const loadWithRetry = async (): Promise<{ default: T }> => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const mod = await importer();
        hasFailed = false;
        return mod;
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries && isRetryableNetworkError(err)) {
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
          continue;
        }
        break;
      }
    }
    hasFailed = true;
    throw lastError;
  };

  let CurrentLazy = React.lazy(loadWithRetry);

  failedLazyResetters.add(() => {
    if (hasFailed) {
      hasFailed = false;
      CurrentLazy = React.lazy(loadWithRetry);
    }
  });

  const RetryableLazyWrapper = (props: React.ComponentProps<T>) => {
    return <CurrentLazy {...props} />;
  };

  return RetryableLazyWrapper;
}
