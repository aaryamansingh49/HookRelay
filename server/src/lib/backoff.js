export const DEFAULT_SCHEDULE = [10_000, 60_000, 300_000, 1_800_000, 7_200_000]; // 10s, 1m, 5m, 30m, 2h

/**
 * Delay before the next automatic retry.
 * attemptsMade = how many attempts already failed (1 after the first failure).
 * Adds ±20% jitter so a burst of failures doesn't retry in lockstep (thundering herd).
 */
export function retryDelay(attemptsMade, schedule = DEFAULT_SCHEDULE, random = Math.random) {
  const base = schedule[Math.min(attemptsMade - 1, schedule.length - 1)] ?? schedule.at(-1);
  const jitter = base * 0.2 * (random() * 2 - 1);
  return Math.max(1000, Math.round(base + jitter));
}
