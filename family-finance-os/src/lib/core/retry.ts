import { ProviderError, RateLimitError } from "@/lib/providers/types";

export interface RetryOptions { retries: number; baseDelayMs: number; maxDelayMs: number; onRetry?: (attempt: number, err: unknown, delayMs: number) => void; sleep?: (ms: number) => Promise<void> }

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Retry עם exponential backoff + jitter. מכבד Retry-After של rate limit. שגיאה שאינה retryable נזרקת מיד. */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const sleep = opts.sleep ?? defaultSleep;
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      const retryable = err instanceof ProviderError ? err.retryable : false;
      if (!retryable || attempt >= opts.retries) throw err;
      attempt++;
      const exp = Math.min(opts.baseDelayMs * 2 ** (attempt - 1), opts.maxDelayMs);
      const delay = err instanceof RateLimitError ? Math.max(err.retryAfterMs, exp) : Math.round(exp / 2 + Math.random() * (exp / 2));
      opts.onRetry?.(attempt, err, delay);
      await sleep(delay);
    }
  }
}
