/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

// useKaneoCreateTab — connection state machine for the Kaneo tab inside the
// assistant creation UI.
//
// Authentication comes from the AionCore Kaneo login session. The tab never
// asks for a base URL or API key: AionCore resolves the instance, lists
// projects and serves role templates/config. The user only picks a project
// and a role before Create is enabled.

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  skillAppliesToRole,
  type KaneoConfigPackage,
  type KaneoProjectSummary,
  type KaneoTemplates,
} from '@/renderer/services/kaneo/kaneoClient';
import { getKaneoContexts, newKaneoInstanceId, type KaneoContext } from '@/renderer/services/kaneo/kaneoContexts';
import {
  importKaneoSkill,
  kaneoProjectAssistantName,
  syncKaneoAssistantForBinding,
  type KaneoExplicitBindingResult,
} from '@/renderer/services/kaneo/kaneoSync';
import { ipcBridge } from '@/common';
import { kaneoProjectApi } from '@/renderer/services/kaneoProject';
import type { Assistant } from '@/common/types/agent/assistantTypes';

export type KaneoConnectPhase = 'idle' | 'connecting' | 'connected' | 'error';

export type KaneoRoleOption = {
  name: string;
  description: string;
  /** False when the key's bound role excludes this role (dim + unselectable). */
  selectable: boolean;
  /** True when this (role, project) pair already has an assistant instance. */
  hasInstance: boolean;
  /** Number of assistant instances for this (role, project) pair. */
  instanceCount: number;
  existingAssistantName: string | null;
};

/** One existing assistant instance for the selected (role, project) pair. */
export type KaneoInstanceOption = {
  contextId: string;
  instanceId: string | null;
  label: string | null;
  assistantName: string;
  workspace: string | null;
};

export type KaneoCreateTabState = {
  phase: KaneoConnectPhase;
  connectError: string | null;
  roles: KaneoRoleOption[];
  projects: KaneoProjectSummary[];
  teamsLoading: boolean;
  projectsError: string | null;
  selectedRole: string | null;
  selectedProjectId: string | null;
  selectRole: (role: string | null) => void;
  selectProject: (projectId: string | null) => void;
  /** Available agent engines (managed agents); loaded once for the tab. */
  engines: Array<{ id: string; name: string }>;
  /** Chosen engine id; defaults to the first available engine. */
  selectedEngineId: string | null;
  selectEngine: (engineId: string) => void;
  /** Optional label for a new parallel instance (blank = primary/auto name). */
  instanceLabel: string;
  setInstanceLabel: (value: string) => void;
  /**
   * `'new'` creates another instance; any other value is the context id of an
   * existing instance to update in place.
   */
  instanceTarget: string;
  selectInstanceTarget: (target: string) => void;
  /** Existing instances for the currently selected (role, project) pair. */
  existingInstances: KaneoInstanceOption[];
  /** True when the selected target updates an existing instance. */
  isUpdatingInstance: boolean;
  /** True when a new instance labelled like an existing one would collide. */
  instanceNameConflict: boolean;
  /** Suggested label for the next parallel instance (null for the first). */
  defaultInstanceLabel: string | null;
  connect: () => void;
  disconnect: () => void;
  canCreate: boolean;
  creating: boolean;
  /** Last successful create result; null until one succeeds. */
  lastResult: KaneoExplicitBindingResult | null;
  create: () => void;
};

const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Accept both the current `{ roles: [{ name, description }] }` shape and the
 * earlier `{ templates: [{ id, name, prompt }] }` shape, so an older AionCore
 * binary cannot crash the assistants page.
 */
export const normalizeTemplates = (input: KaneoTemplates): KaneoTemplates => {
  const raw = input as unknown as { roles?: unknown; templates?: unknown; skills?: unknown; agentRole?: unknown };
  const list = Array.isArray(raw.roles) ? raw.roles : Array.isArray(raw.templates) ? raw.templates : [];
  const roles = list
    .map((entry) => {
      const item = entry as { name?: unknown; id?: unknown; description?: unknown; prompt?: unknown };
      const name = typeof item.name === 'string' ? item.name : typeof item.id === 'string' ? item.id : '';
      const description =
        typeof item.description === 'string' ? item.description : typeof item.prompt === 'string' ? item.prompt : '';
      return { name, description };
    })
    .filter((role) => role.name !== '');
  return {
    roles,
    skills: Array.isArray(raw.skills) ? (raw.skills as KaneoTemplates['skills']) : [],
    agentRole: typeof raw.agentRole === 'string' ? raw.agentRole : null,
  };
};

/**
 * Accept the current role → prompt map and the earlier role-name array, so an
 * older AionCore binary still yields a usable create form.
 */
export const normalizeConfigPackage = (
  input: KaneoConfigPackage,
  roles: KaneoTemplates['roles']
): KaneoConfigPackage => {
  const raw = input as unknown as { roles?: unknown; skills?: unknown };
  const roleMap: Record<string, string> = {};
  if (Array.isArray(raw.roles)) {
    for (const entry of raw.roles) {
      if (typeof entry !== 'string') continue;
      roleMap[entry] = roles.find((role) => role.name === entry)?.description ?? entry;
    }
  } else if (raw.roles && typeof raw.roles === 'object') {
    for (const [name, prompt] of Object.entries(raw.roles)) {
      if (typeof prompt === 'string') roleMap[name] = prompt;
    }
  }
  const skills =
    raw.skills && typeof raw.skills === 'object' && !Array.isArray(raw.skills)
      ? (raw.skills as Record<string, string>)
      : {};
  return { roles: roleMap, skills };
};

const kaneoAssistantList = async (): Promise<Array<{ name: string }>> => {
  try {
    const skills = await ipcBridge.fs.listAvailableSkills.invoke();
    return skills as Array<{ name: string }>;
  } catch {
    return [];
  }
};

export function useKaneoCreateTab(options: {
  existing: Assistant[];
  /** Called once after a successful create, with the new assistant id. */
  onCreated?: (assistantId: string) => void;
}) {
  const { existing, onCreated } = options;

  const [instanceBaseUrl, setInstanceBaseUrl] = useState('');
  const [phase, setPhase] = useState<KaneoConnectPhase>('connecting');
  const [connectError, setConnectError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<KaneoTemplates | null>(null);
  const [configPackage, setConfigPackage] = useState<KaneoConfigPackage | null>(null);
  const [projects, setProjects] = useState<KaneoProjectSummary[]>([]);
  const [teamsLoading, setTeamsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [engines, setEngines] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedEngineId, setSelectedEngineId] = useState<string | null>(null);
  const [instanceLabel, setInstanceLabel] = useState('');
  const [instanceTarget, setInstanceTarget] = useState<string>('new');
  const [lastResult, setLastResult] = useState<KaneoExplicitBindingResult | null>(null);

  // Load the available agent engines once: the create flow requires an
  // explicit engine choice (defaults to the first managed agent).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const managedAgents = await ipcBridge.acpConversation.getManagedAgents.invoke();
        if (cancelled) return;
        const list = (managedAgents as Array<{ id: string; name: string }>)
          .filter((a) => Boolean(a.id))
          .map((a) => ({ id: a.id, name: a.name }));
        setEngines(list);
        setSelectedEngineId((previous) => previous ?? list[0]?.id ?? null);
      } catch {
        if (!cancelled) setEngines([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const connected = phase === 'connected';

  // AionCore requires an explicit team, so aggregate projects per accessible
  // team. Team membership is Kaneo-authoritative and covers owned plus
  // assistant-member teams.
  const loadTeamsAndProjects = useCallback(async () => {
    setTeamsLoading(true);
    setProjectsError(null);
    try {
      const teams = await kaneoProjectApi.teams.invoke();
      const results = await Promise.all(teams.map((team) => kaneoProjectApi.projects.invoke({ teamId: team.id })));
      const byId = new Map<string, KaneoProjectSummary>();
      for (const result of results) {
        for (const project of result.projects ?? []) {
          if (project.archivedAt || byId.has(project.id)) continue;
          byId.set(project.id, {
            id: project.id,
            teamId: project.teamId,
            name: project.name,
            slug: project.slug,
            description: project.description,
          });
        }
      }
      const unique = [...byId.values()];
      setProjects(unique);
      setSelectedProjectId((previous) => {
        if (previous && unique.some((p) => p.id === previous)) return previous;
        return unique[0]?.id ?? null;
      });
    } catch (error) {
      setProjects([]);
      setProjectsError(describeError(error));
    } finally {
      setTeamsLoading(false);
    }
  }, []);

  const resetConnection = useCallback(() => {
    setPhase('idle');
    setConnectError(null);
    setTemplates(null);
    setConfigPackage(null);
    setProjects([]);
    setProjectsError(null);
    setSelectedRole(null);
    setSelectedProjectId(null);
    setLastResult(null);
  }, []);

  const connect = useCallback(async () => {
    setPhase('connecting');
    setConnectError(null);
    try {
      const [bootstrap, tpl, cfg] = await Promise.all([
        kaneoProjectApi.agentBootstrap.invoke(),
        kaneoProjectApi.agentTemplates.invoke(),
        kaneoProjectApi.agentConfigPackage.invoke(),
      ]);
      const normalizedTemplates = normalizeTemplates(tpl);
      setInstanceBaseUrl(bootstrap.baseUrl.trim().replace(/\/+$/, ''));
      setTemplates(normalizedTemplates);
      setConfigPackage(normalizeConfigPackage(cfg, normalizedTemplates.roles));
      setSelectedRole(normalizedTemplates.agentRole ?? null);
      setPhase('connected');
      setProjects([]);
      setProjectsError(null);
      await loadTeamsAndProjects();
    } catch (error) {
      setPhase('error');
      setConnectError(describeError(error));
    }
  }, [loadTeamsAndProjects]);

  // The login session is already established, so the tab connects itself.
  useEffect(() => {
    void connect();
  }, [connect]);

  const disconnect = useCallback(() => resetConnection(), [resetConnection]);

  // Session users are not role-scoped unless AionCore reports a role binding.
  const boundRole: string | null = templates?.agentRole ?? null;
  const normalizedBaseUrl = instanceBaseUrl;
  const pairContexts: KaneoContext[] = useMemo(() => {
    if (!selectedRole || !selectedProjectId) return [];
    return getKaneoContexts().filter(
      (context) =>
        context.baseUrl === normalizedBaseUrl &&
        (context.projectId ?? null) === selectedProjectId &&
        context.agentRole === selectedRole
    );
    // `existing` is included so a post-create assistant-list refresh re-reads
    // contexts (the store itself has no subscription).
  }, [normalizedBaseUrl, selectedRole, selectedProjectId, existing]);
  const roles: KaneoRoleOption[] = useMemo(() => {
    if (!templates) return [];
    const project = projects.find((p) => p.id === selectedProjectId);
    return templates.roles.map((role) => {
      const selectable = !boundRole || boundRole === role.name;
      const expectedName = project ? kaneoProjectAssistantName(project.name, role.name) : null;
      const existingForRole = expectedName ? existing.find((a) => a.name === expectedName) : undefined;
      const instanceCount = project
        ? getKaneoContexts().filter(
            (context) =>
              context.baseUrl === normalizedBaseUrl &&
              (context.projectId ?? null) === project.id &&
              context.agentRole === role.name
          ).length
        : 0;
      return {
        name: role.name,
        description: role.description,
        selectable,
        hasInstance: instanceCount > 0,
        instanceCount,
        existingAssistantName: existingForRole?.name ?? null,
      };
    });
  }, [templates, boundRole, selectedProjectId, projects, existing, normalizedBaseUrl]);

  // Existing instances of the selected pair, with their assistant names so
  // the user can choose between creating a new parallel instance and updating
  // one that already exists.
  const existingInstances: KaneoInstanceOption[] = useMemo(() => {
    const project = projects.find((p) => p.id === selectedProjectId);
    return pairContexts.map((context) => {
      const assistant = project
        ? existing.find(
            (candidate) =>
              candidate.name ===
              kaneoProjectAssistantName(project.name, context.agentRole, context.instanceLabel ?? undefined)
          )
        : undefined;
      return {
        contextId: context.id,
        instanceId: context.instanceId ?? null,
        label: context.instanceLabel ?? null,
        assistantName:
          assistant?.name ??
          (project && selectedRole ? kaneoProjectAssistantName(project.name, selectedRole, context.instanceLabel) : ''),
        workspace: context.workspace,
      };
    });
  }, [pairContexts, projects, selectedProjectId, selectedRole, existing]);

  // Reset the target whenever the pair changes; the user must re-pick an
  // existing instance deliberately.
  useEffect(() => {
    setInstanceTarget('new');
  }, [selectedRole, selectedProjectId]);

  // First free "Instance N" label for a parallel instance.
  const defaultInstanceLabel = useMemo(() => {
    if (pairContexts.length === 0) return null;
    const used = new Set(
      pairContexts.map((context) => (context.instanceLabel ?? '').trim().toLowerCase()).filter(Boolean)
    );
    let ordinal = 2;
    while (used.has(`instance ${ordinal}`)) ordinal += 1;
    return `Instance ${ordinal}`;
  }, [pairContexts]);

  const selectedTargetContext = pairContexts.find((context) => context.id === instanceTarget);
  const isUpdatingInstance = Boolean(selectedTargetContext);
  const proposedInstanceLabel = isUpdatingInstance
    ? (selectedTargetContext?.instanceLabel ?? null)
    : pairContexts.length === 0
      ? instanceLabel.trim() || null
      : instanceLabel.trim() || defaultInstanceLabel || 'Instance';
  const selectedProject = projects.find((p) => p.id === selectedProjectId);
  const proposedInstanceName =
    selectedProject && selectedRole
      ? kaneoProjectAssistantName(selectedProject.name, selectedRole, proposedInstanceLabel)
      : null;
  // Additional instances need unique names; two contexts sharing one name
  // would make context → assistant recovery ambiguous.
  const instanceNameConflict = Boolean(
    !isUpdatingInstance &&
    pairContexts.length > 0 &&
    proposedInstanceName &&
    existing.some((assistant) => assistant.name === proposedInstanceName)
  );

  const canCreate = Boolean(
    connected && selectedRole && selectedProjectId && configPackage?.roles[selectedRole] && !instanceNameConflict
  );

  const create = useCallback(async () => {
    if (!canCreate || !templates || !configPackage) return;
    const role = selectedRole!;
    const project = projects.find((p) => p.id === selectedProjectId);
    if (!project) return;
    const updatingContext = pairContexts.find((context) => context.id === instanceTarget);
    // A pair with no instance yet creates the primary instance (historical
    // naming/workspace). Every later create is a distinct parallel instance
    // with its own label, context and managed workspace directory.
    const instanceId = updatingContext
      ? (updatingContext.instanceId ?? null)
      : pairContexts.length > 0
        ? newKaneoInstanceId()
        : null;
    const effectiveInstanceLabel = updatingContext
      ? (updatingContext.instanceLabel ?? null)
      : instanceId
        ? instanceLabel.trim() || defaultInstanceLabel || 'Instance'
        : instanceLabel.trim() || null;
    setCreating(true);
    try {
      // Import applicable skills (shared pool, idempotent overwrite).
      const enabledSkills: string[] = [];
      const installedSkills = await kaneoAssistantList();
      const installedNames = new Set(installedSkills.map((s) => s.name));
      for (const skill of templates.skills) {
        if (!skillAppliesToRole(skill.forRoles, role)) continue;
        const content = configPackage.skills[skill.name];
        if (content === undefined) {
          // Already installed in a previous session: keep using it.
          const installedName = `kaneo-${skill.name}`;
          if (installedNames.has(installedName)) enabledSkills.push(installedName);
          continue;
        }
        const importResult = await importKaneoSkill(skill.name, content);
        if (importResult.ok === true) enabledSkills.push(importResult.name);
        else console.warn(`[kaneo] skill import failed for ${skill.name}: ${importResult.error}`);
      }

      const description =
        templates.roles.find((r) => r.name === role)?.description ?? `Kaneo ${role} agent for ${project.name}`;

      const result = await syncKaneoAssistantForBinding({
        baseUrl: normalizedBaseUrl,
        project: { id: project.id, name: project.name, slug: project.slug },
        role,
        instanceId,
        instanceLabel: effectiveInstanceLabel,
        agentsMd: configPackage.roles[role],
        description,
        enabledSkills,
        existing,
        agentId: selectedEngineId ?? undefined,
        manifest: null,
        repoIntegration: null,
      });

      setLastResult(result);
      setInstanceLabel('');
      setInstanceTarget('new');
      onCreated?.(result.assistantId);
    } catch (error) {
      setPhase('error');
      setConnectError(describeError(error));
    } finally {
      setCreating(false);
    }
  }, [
    canCreate,
    configPackage,
    existing,
    onCreated,
    projects,
    pairContexts,
    instanceTarget,
    instanceLabel,
    defaultInstanceLabel,
    normalizedBaseUrl,
    selectedEngineId,
    selectedProjectId,
    selectedRole,
    templates,
  ]);

  return {
    phase,
    connectError,
    roles,
    projects,
    teamsLoading,
    projectsError,
    selectedRole,
    selectedProjectId,
    selectRole: setSelectedRole,
    selectProject: setSelectedProjectId,
    engines,
    selectedEngineId,
    selectEngine: setSelectedEngineId,
    instanceLabel,
    setInstanceLabel,
    instanceTarget,
    selectInstanceTarget: setInstanceTarget,
    existingInstances,
    isUpdatingInstance,
    instanceNameConflict,
    defaultInstanceLabel,
    connect,
    disconnect,
    canCreate,
    creating,
    lastResult,
    create,
  };
}

export type KaneoCreateTabController = ReturnType<typeof useKaneoCreateTab>;
