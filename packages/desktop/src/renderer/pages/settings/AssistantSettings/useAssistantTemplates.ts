/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

// useAssistantTemplates — unified gallery data source.
//
// Official templates come from the embedded assistant catalog served by
// AionCore. Kaneo role templates are fetched through the linked Kaneo API and
// merged into the same shape. A template can be instantiated any number of
// times; every instance receives its own workspace from the backend.

import { ipcBridge } from '@/common';
import type { Assistant, AssistantTemplate } from '@/common/types/agent/assistantTypes';
import { importKaneoSkill } from '@/renderer/services/kaneo/kaneoSync';
import { isKaneoLinkRequired, isKaneoUnavailable, kaneoProjectApi } from '@/renderer/services/kaneoProject';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { normalizeConfigPackage, normalizeTemplates } from './useKaneoCreateTab';

const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export type CreateAssistantFromTemplateOptions = {
  /** Explicit instance name; a unique default is generated when omitted. */
  name?: string;
  /** Runtime engine override; the template default is used when omitted. */
  agentId?: string;
  locale: string;
};

export type AssistantTemplatesController = {
  templates: AssistantTemplate[];
  instancesByTemplate: Map<string, Assistant[]>;
  loading: boolean;
  error: string | null;
  kaneoError: string | null;
  refresh: () => Promise<void>;
  createFromTemplate: (template: AssistantTemplate, options: CreateAssistantFromTemplateOptions) => Promise<Assistant>;
};

/** First `<base>`, `<base> (2)`, ... that is not already used. */
export function uniqueAssistantName(base: string, existing: Array<{ name: string }>): string {
  const trimmed = base.trim() || 'Assistant';
  const used = new Set(existing.map((assistant) => assistant.name.trim().toLowerCase()));
  if (!used.has(trimmed.toLowerCase())) return trimmed;
  let ordinal = 2;
  while (used.has(`${trimmed} (${ordinal})`.toLowerCase())) ordinal += 1;
  return `${trimmed} (${ordinal})`;
}

const normalizeKaneoTemplates = (raw: Awaited<ReturnType<typeof kaneoProjectApi.agentTemplates.invoke>>) => {
  if (Array.isArray(raw.templates) && raw.templates.length > 0) {
    return raw.templates.map<AssistantTemplate>((template) => ({
      id: template.id,
      source: 'kaneo',
      role: template.role,
      name: template.name,
      name_i18n: {},
      description: template.description,
      description_i18n: {},
      avatar: template.avatar,
      skills: template.skills ?? [],
      prompts: template.prompts ?? [],
      prompts_i18n: {},
      content: template.content ?? '',
      sort_order: template.sortOrder,
    }));
  }

  // Older AionCore builds only return metadata; fall back to the normalized
  // roles list so the gallery still renders (rules arrive with the config
  // package during instantiation).
  const normalized = normalizeTemplates(raw);
  return normalized.roles.map<AssistantTemplate>((role, index) => ({
    id: `kaneo:${role.name}`,
    source: 'kaneo',
    role: role.name,
    name: role.description,
    name_i18n: {},
    description: role.description,
    description_i18n: {},
    avatar: '🧩',
    skills: normalized.skills
      .filter((skill) => skill.forRoles === null || skill.forRoles.includes(role.name))
      .map((skill) => skill.name),
    prompts: [],
    prompts_i18n: {},
    content: '',
    sort_order: index,
  }));
};

export function useAssistantTemplates(options: {
  existing: Assistant[];
  localeKey: string;
}): AssistantTemplatesController {
  const { existing, localeKey } = options;
  const [templates, setTemplates] = useState<AssistantTemplate[]>([]);
  const [configPackage, setConfigPackage] = useState<ReturnType<typeof normalizeConfigPackage> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kaneoError, setKaneoError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    setKaneoError(null);

    const official = await ipcBridge.assistants.templates
      .invoke({ locale: localeKey })
      .then((loaded) =>
        loaded.map<AssistantTemplate>((template) => ({
          ...template,
          name_i18n: template.name_i18n ?? {},
          description_i18n: template.description_i18n ?? {},
          skills: template.skills ?? [],
          prompts: template.prompts ?? [],
          prompts_i18n: template.prompts_i18n ?? {},
        }))
      )
      .catch((loadError: unknown) => {
        setError(describeError(loadError));
        return [] as AssistantTemplate[];
      });

    let kaneo: AssistantTemplate[] = [];
    try {
      const [rawTemplates, rawConfig] = await Promise.all([
        kaneoProjectApi.agentTemplates.invoke(),
        kaneoProjectApi.agentConfigPackage.invoke(),
      ]);
      kaneo = normalizeKaneoTemplates(rawTemplates);
      setConfigPackage(normalizeConfigPackage(rawConfig, normalizeTemplates(rawTemplates).roles));
    } catch (loadError) {
      if (!isKaneoLinkRequired(loadError) && !isKaneoUnavailable(loadError)) {
        setKaneoError(describeError(loadError));
      }
      setConfigPackage(null);
    }

    const sourceRank = (template: AssistantTemplate) => (template.source === 'official' ? 0 : 1);
    setTemplates(
      [...official, ...kaneo].toSorted(
        (a, b) => sourceRank(a) - sourceRank(b) || a.sort_order - b.sort_order || a.name.localeCompare(b.name)
      )
    );
    setLoading(false);
  }, [localeKey]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const instancesByTemplate = useMemo(() => {
    const grouped = new Map<string, Assistant[]>();
    for (const assistant of existing) {
      const templateId = assistant.template_id;
      if (!templateId) continue;
      const bucket = grouped.get(templateId);
      if (bucket) bucket.push(assistant);
      else grouped.set(templateId, [assistant]);
    }
    return grouped;
  }, [existing]);

  const createFromTemplate = useCallback(
    async (template: AssistantTemplate, createOptions: CreateAssistantFromTemplateOptions) => {
      const name = createOptions.name?.trim() || uniqueAssistantName(template.name, existing);

      let agentId = createOptions.agentId || template.agent_id;
      if (!agentId) {
        const managedAgents = await ipcBridge.acpConversation.getManagedAgents.invoke();
        agentId = managedAgents.find((agent) => Boolean(agent.id))?.id;
      }

      let enabledSkills: string[] = [];
      let customSkills: string[] = [];
      if (template.source === 'official') {
        enabledSkills = template.skills ?? [];
      } else {
        const installed = await ipcBridge.fs.listAvailableSkills.invoke().catch((): Array<{ name: string }> => []);
        const installedNames = new Set(installed.map((skill) => skill.name));
        const importedSkills = await Promise.all(
          (template.skills ?? []).map(async (skill) => {
            const content = configPackage?.skills[skill];
            if (content === undefined) {
              return installedNames.has(`kaneo-${skill}`) ? `kaneo-${skill}` : null;
            }
            const imported = await importKaneoSkill(skill, content);
            return imported.ok === true ? imported.name : null;
          })
        );
        customSkills = importedSkills.filter((name): name is string => name !== null);
      }

      const created = await ipcBridge.assistants.create.invoke({
        template_id: template.id,
        name,
        description: template.description,
        avatar: template.avatar,
        agent_id: agentId,
        enabled_skills: enabledSkills.length > 0 ? enabledSkills : undefined,
        custom_skill_names: customSkills.length > 0 ? customSkills : undefined,
        recommended_prompts: (template.prompts ?? []).length > 0 ? template.prompts : undefined,
      });

      if ((template.content ?? '').trim()) {
        await ipcBridge.fs.writeAssistantRule.invoke({
          assistant_id: created.id,
          locale: createOptions.locale,
          content: template.content,
        });
      }

      return created;
    },
    [configPackage, existing]
  );

  return {
    templates,
    instancesByTemplate,
    loading,
    error,
    kaneoError,
    refresh,
    createFromTemplate,
  };
}
