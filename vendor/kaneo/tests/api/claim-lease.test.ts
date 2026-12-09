/**
 * Pure tests for the claim lease and the stage helpers the guards share.
 */

import { describe, expect, it } from 'vitest';
import {
  claimLeaseMs,
  DEFAULT_CLAIM_LEASE_MS,
  isStalledClaim,
  nextClaimExpiry,
} from '../../apps/api/src/task/claim-lease';

describe('claim lease', () => {
  it('defaults to thirty minutes and honours a configured override', () => {
    const previous = process.env.KANEO_CLAIM_LEASE_MS;
    delete process.env.KANEO_CLAIM_LEASE_MS;
    expect(claimLeaseMs()).toBe(DEFAULT_CLAIM_LEASE_MS);

    process.env.KANEO_CLAIM_LEASE_MS = '1000';
    expect(claimLeaseMs()).toBe(1000);
    process.env.KANEO_CLAIM_LEASE_MS = 'not-a-number';
    expect(claimLeaseMs()).toBe(DEFAULT_CLAIM_LEASE_MS);

    if (previous === undefined) delete process.env.KANEO_CLAIM_LEASE_MS;
    else process.env.KANEO_CLAIM_LEASE_MS = previous;
  });

  it('computes expiry from the lease', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const expiry = nextClaimExpiry(now);
    expect(expiry.getTime() - now.getTime()).toBe(claimLeaseMs());
  });

  it('treats an elapsed claim as stalled only while work is expected', () => {
    const now = new Date('2026-01-01T00:30:00Z');
    const expired = new Date('2026-01-01T00:29:00Z');
    const future = new Date('2026-01-01T00:31:00Z');

    expect(isStalledClaim({ claimedBy: 'key', claimExpiresAt: expired, status: 'in-progress' }, now)).toBe(
      true
    );
    expect(isStalledClaim({ claimedBy: 'key', claimExpiresAt: future, status: 'in-progress' }, now)).toBe(
      false
    );
    expect(isStalledClaim({ claimedBy: null, claimExpiresAt: expired, status: 'in-progress' }, now)).toBe(
      false
    );
    expect(isStalledClaim({ claimedBy: 'key', claimExpiresAt: expired, status: 'done' }, now)).toBe(false);
    expect(isStalledClaim({ claimedBy: 'key', claimExpiresAt: expired, status: 'paused' }, now)).toBe(false);
  });
});
