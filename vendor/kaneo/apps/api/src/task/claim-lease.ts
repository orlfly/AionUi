/** Default lifetime of an implementation claim, in milliseconds. */
export const DEFAULT_CLAIM_LEASE_MS = 30 * 60 * 1000;

/**
 * Configured claim lifetime. Operators may shorten it for tests or tighten it
 * for a deployment; an invalid value falls back to the default.
 */
export function claimLeaseMs(): number {
  const raw = process.env.KANEO_CLAIM_LEASE_MS;
  if (!raw) return DEFAULT_CLAIM_LEASE_MS;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_CLAIM_LEASE_MS;
}

/** Expiry to store on a fresh claim or a renewal. */
export function nextClaimExpiry(from: Date = new Date()): Date {
  return new Date(from.getTime() + claimLeaseMs());
}

type ClaimFields = {
  claimedBy?: string | null;
  claimExpiresAt?: Date | null;
  status?: string;
};

const TERMINAL = new Set([
  "done",
  "completed",
  "complete",
  "closed",
  "cancelled",
  "canceled",
  "archived",
  "deleted",
]);

/**
 * A claim is stalled when a key holds it, the lease elapsed, and the task is
 * still in a stage where someone could act. Terminal and paused tasks are not
 * stalled: nobody is expected to be working them.
 */
export function isStalledClaim(
  task: ClaimFields,
  now: Date = new Date(),
): boolean {
  if (!task.claimedBy || !task.claimExpiresAt) return false;
  if (task.status && (TERMINAL.has(task.status) || task.status === "paused")) {
    return false;
  }
  return task.claimExpiresAt.getTime() <= now.getTime();
}
