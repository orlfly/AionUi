/**
 * Pure tests for the shared agent status policy.
 *
 * `update-task-status`, `pause-task`, `resume-task`, and `release-task` all
 * call `assertStatusTransition`, so these cases describe every agent path.
 */

import { describe, expect, it } from 'vitest';
import type { AgentRole } from '@kaneo/permissions';
import {
  checkStatusTransition,
  resumeTargetStatus,
  type StatusTransitionInput,
} from '../../apps/api/src/task/task-stage';

const HOLDER = 'agent-key-holder';
const OTHER = 'agent-key-other';

function input(overrides: Partial<StatusTransitionInput> = {}): StatusTransitionInput {
  return {
    currentStatus: 'to-do',
    nextStatus: 'in-progress',
    requiredRole: null,
    submittedRole: null,
    claimedBy: null,
    agentRole: 'coding',
    agentKeyId: HOLDER,
    ...overrides,
  };
}

function allowed(overrides: Partial<StatusTransitionInput> = {}): boolean {
  return checkStatusTransition(input(overrides)).allowed;
}

describe('status transition policy', () => {
  it('leaves humans unrestricted', () => {
    expect(allowed({ agentRole: undefined, currentStatus: 'in-testing', nextStatus: 'done' })).toBe(true);
  });

  it('treats an unchanged status as no transition', () => {
    expect(allowed({ currentStatus: 'in-testing', nextStatus: 'in-testing' })).toBe(true);
  });

  it('lets any agent hand work back', () => {
    expect(allowed({ currentStatus: 'in-progress', nextStatus: 'paused' })).toBe(true);
    expect(allowed({ currentStatus: 'in-progress', nextStatus: 'to-do' })).toBe(true);
    expect(allowed({ currentStatus: 'in-review', nextStatus: 'to-do' })).toBe(true);
  });

  it('keeps a gate held by another agent', () => {
    const verdict = checkStatusTransition(
      input({
        currentStatus: 'in-testing',
        nextStatus: 'to-do',
        agentRole: 'coding',
        claimedBy: OTHER,
      })
    );
    expect(verdict).toEqual({ allowed: false, reason: 'in-testing gate is claimed by another agent' });
    expect(allowed({ currentStatus: 'in-testing', nextStatus: 'paused', claimedBy: OTHER })).toBe(false);
  });

  it('requires the coding role to submit to review before a gate', () => {
    expect(allowed({ currentStatus: 'to-do', nextStatus: 'in-review' })).toBe(true);
    expect(allowed({ currentStatus: 'in-progress', nextStatus: 'in-review' })).toBe(true);
    expect(allowed({ currentStatus: 'in-progress', nextStatus: 'in-testing' })).toBe(false);
    expect(allowed({ currentStatus: 'to-do', nextStatus: 'done' })).toBe(false);
  });

  it('only the claimed testing agent finishes the testing gate', () => {
    expect(
      allowed({
        currentStatus: 'in-testing',
        nextStatus: 'ready-for-release',
        agentRole: 'testing',
        claimedBy: HOLDER,
      })
    ).toBe(true);
    expect(
      allowed({
        currentStatus: 'in-testing',
        nextStatus: 'in-progress',
        agentRole: 'testing',
        claimedBy: HOLDER,
      })
    ).toBe(true);
    expect(
      allowed({
        currentStatus: 'in-testing',
        nextStatus: 'ready-for-release',
        agentRole: 'testing',
        claimedBy: null,
      })
    ).toBe(false);
    expect(
      allowed({
        currentStatus: 'in-testing',
        nextStatus: 'ready-for-release',
        agentRole: 'devops',
        claimedBy: HOLDER,
      })
    ).toBe(false);
  });

  it('only the owning artifact role accepts artifact work', () => {
    expect(
      allowed({
        currentStatus: 'in-acceptance',
        nextStatus: 'done',
        agentRole: 'product-design',
        submittedRole: 'product-design',
        claimedBy: HOLDER,
      })
    ).toBe(true);
    expect(
      allowed({
        currentStatus: 'in-acceptance',
        nextStatus: 'done',
        agentRole: 'architecture-design',
        submittedRole: 'product-design',
        claimedBy: HOLDER,
      })
    ).toBe(false);
    expect(
      allowed({
        currentStatus: 'in-acceptance',
        nextStatus: 'done',
        agentRole: 'product-design',
        submittedRole: 'product-design',
        claimedBy: null,
      })
    ).toBe(false);
  });

  it('only the claimed devops agent releases a release gate', () => {
    expect(
      allowed({
        currentStatus: 'ready-for-release',
        nextStatus: 'done',
        agentRole: 'devops',
        claimedBy: HOLDER,
      })
    ).toBe(true);
    expect(
      allowed({
        currentStatus: 'ready-for-release',
        nextStatus: 'done',
        agentRole: 'coding',
        claimedBy: HOLDER,
      })
    ).toBe(false);
    expect(
      allowed({
        currentStatus: 'ready-for-release',
        nextStatus: 'in-progress',
        agentRole: 'devops',
        claimedBy: OTHER,
      })
    ).toBe(false);
  });

  it('sends passed review to the stage the submission kind needs', () => {
    expect(
      allowed({
        currentStatus: 'in-review',
        nextStatus: 'in-testing',
        agentRole: 'code-review',
        submittedRole: 'coding',
      })
    ).toBe(true);
    expect(
      allowed({
        currentStatus: 'in-review',
        nextStatus: 'in-acceptance',
        agentRole: 'code-review',
        submittedRole: 'product-design',
      })
    ).toBe(true);
    // Code work may not skip testing.
    expect(
      allowed({
        currentStatus: 'in-review',
        nextStatus: 'in-acceptance',
        agentRole: 'code-review',
        submittedRole: 'coding',
      })
    ).toBe(false);
    // A reviewer may always send work back.
    expect(
      allowed({
        currentStatus: 'in-review',
        nextStatus: 'in-progress',
        agentRole: 'code-review',
      })
    ).toBe(true);
  });

  it('resumes a paused task into the stage it was paused from', () => {
    expect(
      resumeTargetStatus('testing', 'coding')
    ).toEqual({ status: 'in-testing', requiredRole: 'testing' });
    expect(
      resumeTargetStatus('devops', 'coding')
    ).toEqual({ status: 'ready-for-release', requiredRole: 'devops' });
    expect(
      resumeTargetStatus('product-design', 'product-design')
    ).toEqual({ status: 'in-acceptance', requiredRole: 'product-design' });
    expect(
      resumeTargetStatus('code-review', 'coding')
    ).toEqual({ status: 'in-review', requiredRole: 'code-review' });
    expect(
      resumeTargetStatus('coding', 'coding')
    ).toEqual({ status: 'in-progress', requiredRole: 'coding' });

    const gateResume: AgentRole = 'testing';
    expect(
      allowed({
        currentStatus: 'paused',
        nextStatus: 'in-testing',
        requiredRole: 'testing',
        agentRole: gateResume,
      })
    ).toBe(true);
    // Dropping a paused gate task into in-progress would skip the gate.
    expect(
      allowed({
        currentStatus: 'paused',
        nextStatus: 'in-progress',
        requiredRole: 'testing',
        agentRole: gateResume,
      })
    ).toBe(false);
  });
});
