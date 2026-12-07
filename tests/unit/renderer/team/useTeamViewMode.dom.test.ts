/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, test } from 'vitest';
import { useTeamViewMode } from '@/renderer/pages/team/hooks/useTeamViewMode';

beforeEach(() => localStorage.clear());

test('migrates legacy "flow" stored value to the activity view', () => {
  localStorage.setItem('team-view-mode-t1', 'flow');
  const { result } = renderHook(() => useTeamViewMode('t1'));
  expect(result.current[0]).toBe('activity');
});

test('migrates legacy "board" stored value to the activity view', () => {
  localStorage.setItem('team-view-mode-t1', 'board');
  const { result } = renderHook(() => useTeamViewMode('t1'));
  expect(result.current[0]).toBe('activity');
});

test('persists the new board selection under the versioned key', () => {
  const { result } = renderHook(() => useTeamViewMode('t1'));
  act(() => result.current[1]('board'));
  expect(localStorage.getItem('team-view-mode-v2-t1')).toBe('board');
});
