/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Select, Tooltip } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type {
  KaneoAssignmentHealth,
  KaneoAssignmentHealthWindow,
} from '@/common/types/kaneoProjects';
import {
  ASSIGNMENT_HEALTH_WINDOWS,
  useAssignmentHealth,
} from '@renderer/pages/projects/hooks/useAssignmentHealth';

type Props = {
  projectId?: string;
  window: KaneoAssignmentHealthWindow;
  onWindowChange: (window: KaneoAssignmentHealthWindow) => void;
  /** Pushed by the board after a change so the strip does not lag a full poll. */
  refreshToken?: number;
};

const formatSeconds = (seconds: number | null): string => {
  if (seconds === null) return '—';
  if (seconds < 90) return `${Math.round(seconds)}s`;
  const minutes = seconds / 60;
  if (minutes < 90) return `${Math.round(minutes)}m`;
  const hours = minutes / 60;
  if (hours < 48) return `${Math.round(hours)}h`;
  return `${Math.round(hours / 24)}d`;
};

const Metric: React.FC<{ label: string; value: React.ReactNode; hint?: string }> = ({ label, value, hint }) => {
  const body = (
    <div className='flex flex-col gap-1px'>
      <span className='text-11px text-t-tertiary'>{label}</span>
      <span className='text-13px font-medium text-t-primary'>{value}</span>
    </div>
  );
  return hint ? <Tooltip content={hint}>{body}</Tooltip> : body;
};

/**
 * Assignment health for the selected board, computed by the service from the
 * board records alone. Every actionable number states the window it covers, and
 * the strip says how many records could not be attributed to a person or agent.
 */
const AssignmentHealthStrip: React.FC<Props> = ({ projectId, window, onWindowChange, refreshToken }) => {
  const { t } = useTranslation();
  const { health } = useAssignmentHealth(projectId, window, refreshToken);

  if (!projectId || !health) return null;

  const uncoveredRoles = health.gateCoverage.roles.filter((role) => !role.covered);
  const claimLatency = health.claimLatency;

  return (
    <div
      className='flex flex-wrap items-center gap-16px border-b border-solid border-[var(--color-border-2)] bg-[var(--color-bg-2)] px-12px py-8px'
      data-testid='team-board-health'
    >
      <div className='flex items-center gap-6px'>
        <span className='text-12px text-t-secondary'>
          {t('team.board.health.title', { defaultValue: 'Assignment health' })}
        </span>
        <Select
          size='mini'
          data-testid='team-board-health-window'
          value={window}
          style={{ width: 96 }}
          onChange={(value) => onWindowChange(String(value) as KaneoAssignmentHealthWindow)}
          options={ASSIGNMENT_HEALTH_WINDOWS.map((key) => ({
            label: t(`team.board.health.window.${key}`, { defaultValue: key }),
            value: key,
          }))}
        />
      </div>

      <Metric
        label={t('team.board.health.claimLatency', { defaultValue: 'Claim latency p50 / p90' })}
        value={`${formatSeconds(claimLatency.p50Seconds)} / ${formatSeconds(claimLatency.p90Seconds)}`}
        hint={t('team.board.health.claimLatencyHint', {
          defaultValue: '{{samples}} claims in the window.',
          samples: claimLatency.samples,
        })}
      />

      <Metric
        label={t('team.board.health.unclaimed', { defaultValue: 'Unclaimed past the deadline' })}
        value={
          <span data-testid='team-board-health-unclaimed'>
            {health.pastDeadline.count} / {health.unclaimed.count}
          </span>
        }
        hint={t('team.board.health.unclaimedHint', {
          defaultValue: 'Assigned tasks nobody claimed within {{seconds}} seconds.',
          seconds: health.unclaimed.claimDeadlineSeconds,
        })}
      />

      <Metric
        label={t('team.board.health.releases', { defaultValue: 'Released' })}
        value={
          <span data-testid='team-board-health-releases'>
            {health.releases.count} ({health.releases.abandonedCount}{' '}
            {t('team.board.health.abandoned', { defaultValue: 'abandoned' })})
          </span>
        }
      />

      <Metric
        label={t('team.board.health.gateCoverage', { defaultValue: 'Gate coverage' })}
        value={
          <span data-testid='team-board-health-gates'>
            {uncoveredRoles.length === 0
              ? t('team.board.health.gateCovered', { defaultValue: 'all covered' })
              : uncoveredRoles.map((role) => t(`team.role.${role.role}`, { defaultValue: role.role })).join(', ')}
          </span>
        }
      />

      <Metric
        label={t('team.board.health.unknownAttribution', { defaultValue: 'Unattributed records' })}
        value={<span data-testid='team-board-health-unknown'>{health.attribution.unknown}</span>}
        hint={t('team.board.health.unknownAttributionHint', {
          defaultValue: 'Records with no person or agent recorded, out of {{total}}.',
          total: health.attribution.total,
        })}
      />
    </div>
  );
};

export type { KaneoAssignmentHealth };
export default AssignmentHealthStrip;
