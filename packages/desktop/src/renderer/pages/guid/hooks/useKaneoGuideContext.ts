/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

// Kaneo Guide integration hook.
//
// An assistant does not own a project. The project is derived at prompt time:
// assistant -> Kaneo team roster -> team projects -> selected project. The
// resolved context is only a (project, role) execution configuration.

import { configService } from '@/common/config/configService';
import type { KaneoProject, KaneoTeam } from '@/common/types/kaneoProjects';
import {
  resolveAssistantProjectContext,
  setTeamProjectSelection,
  type KaneoAssistantProjectResolution,
} from '@/renderer/services/kaneo/kaneoTeamProject';
import { getKaneoContexts, updateKaneoContext, type KaneoContext } from '@/renderer/services/kaneo/kaneoContexts';
import { useCallback, useEffect, useMemo, useState } from 'react';

/** Re-render trigger for context config changes. */
let contextsVersion = 0;
export function bumpKaneoContextsVersion(): void {
  contextsVersion += 1;
}

export const KANEO_EXPIRY_WARN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type KaneoGuideContextState = {
  /** Resolved project context for the selected assistant (undefined when none). */
  context: KaneoContext | undefined;
  /** The assistant's Kaneo team, when one was found. */
  team: KaneoTeam | null;
  /** Projects owned by that team. */
  projects: KaneoProject[];
  /** Selected project, or null when the team has none or needs a choice. */
  project: KaneoProject | null;
  /** Why a project is unavailable. */
  status: KaneoAssistantProjectResolution['status'];
  /** Persist a project choice for this team and re-resolve. */
  selectProject: (projectId: string) => Promise<void>;
  /** True while the roster/project lookup is in flight. */
  loading: boolean;
  /** True when the active context (not necessarily the matched one) is degraded. */
  activeContextDegraded: boolean;
  /** Expiry within the 7-day warning window. */
  expiringSoon: boolean;
  /** Expiry already passed. */
  expired: boolean;
};

export type KaneoGuideAssistantHint = {
  id: string;
  name?: string;
  template_id?: string;
  context?: string;
};

/**
 * Resolve the selected assistant's team project and the Guide-facing badge
 * state. Also preselects the project workspace unless the user already chose a
 * different directory this session.
 */
export function useKaneoGuideContext(options: {
  selectedAssistant: KaneoGuideAssistantHint | null;
  /** Current workspace dir value + setter from useGuidInput. */
  dir: string;
  setDir: (dir: string) => void;
}): KaneoGuideContextState {
  const { selectedAssistant, dir, setDir } = options;
  const selectedAssistantId = selectedAssistant?.id ?? null;
  const [version, setVersion] = useState(contextsVersion);
  const [lookupVersion, setLookupVersion] = useState(0);
  const [resolution, setResolution] = useState<KaneoAssistantProjectResolution | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Poll-free refresh: contexts change on import/sync; a storage-event style
    // signal is not available for config, so subscribe if exposed later.
    const timer = setInterval(() => {
      if (contextsVersion !== version) setVersion(contextsVersion);
    }, 1000);
    return () => clearInterval(timer);
  }, [version]);

  const templateId = selectedAssistant?.template_id;
  const presetContext = selectedAssistant?.context;
  const assistantName = selectedAssistant?.name;

  useEffect(() => {
    if (!selectedAssistantId) {
      setResolution(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void resolveAssistantProjectContext(selectedAssistantId, {
      name: assistantName,
      template_id: templateId,
      context: presetContext,
    })
      .then((next) => {
        if (!cancelled) setResolution(next);
      })
      .catch((error) => {
        console.warn('[kaneo] failed to resolve assistant team project', error);
        if (!cancelled) {
          setResolution({ status: 'no-team', team: null, projects: [], project: null, context: null });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedAssistantId, assistantName, templateId, presetContext, lookupVersion]);

  const contexts = useMemo(() => {
    void version;
    return getKaneoContexts();
  }, [version, lookupVersion]);

  const context = resolution?.context ?? undefined;
  const team = resolution?.team ?? null;
  const projects = resolution?.projects ?? [];
  const project = resolution?.project ?? null;
  const status = resolution?.status ?? 'no-team';

  // Workspace preselection: default to the resolved project workspace, but
  // never override a directory the user picked outside the managed root.
  const kaneoWorkspaces = useMemo(
    () => new Set(contexts.map((c) => c.workspace).filter((w): w is string => Boolean(w))),
    [contexts]
  );
  useEffect(() => {
    if (!context?.workspace) return;
    if (dir && !kaneoWorkspaces.has(dir)) return;
    setDir(context.workspace);
  }, [context?.workspace, dir, kaneoWorkspaces, setDir]);

  const selectProject = useCallback(
    async (projectId: string) => {
      if (!team) return;
      await setTeamProjectSelection(team.id, projectId);
      setLookupVersion((value) => value + 1);
    },
    [team]
  );

  const activeContextId = configService.get('kaneo.activeContextId');
  const activeContext = useMemo(() => contexts.find((c) => c.id === activeContextId), [activeContextId, contexts]);

  const expiry = useMemo(() => {
    if (!context?.keyExpiresAt) return { expiringSoon: false, expired: false };
    const ts = new Date(context.keyExpiresAt).getTime();
    if (Number.isNaN(ts)) return { expiringSoon: false, expired: false };
    return {
      expiringSoon: ts - Date.now() < KANEO_EXPIRY_WARN_WINDOW_MS,
      expired: ts <= Date.now(),
    };
  }, [context?.keyExpiresAt]);

  return {
    context,
    team,
    projects,
    project,
    status,
    selectProject,
    loading,
    activeContextDegraded: Boolean(activeContext?.degraded),
    expiringSoon: expiry.expiringSoon,
    expired: expiry.expired,
  };
}

/**
 * Mark a context degraded (403 bound-project / 401 expired-key semantics, D7).
 * Clearing happens automatically on the next successful sync (upsert refreshes
 * `degraded` from the manifest).
 */
export async function markKaneoContextDegraded(contextId: string, reason: string): Promise<void> {
  await updateKaneoContext(contextId, { degraded: true, degradedReason: reason });
  bumpKaneoContextsVersion();
}
