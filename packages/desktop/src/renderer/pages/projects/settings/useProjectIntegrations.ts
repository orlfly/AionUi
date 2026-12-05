/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import useSWR from 'swr';
import type {
  KaneoGithubAppInfo,
  KaneoGiteaIntegration,
  KaneoGithubIntegration,
  KaneoGitlabIntegration,
  KaneoIntegrationProvider,
  KaneoProjectIntegration,
} from '@/common/types/kaneoIntegrations';
import type { KaneoProject } from '@/common/types/kaneoProjects';
import { kaneoKeys, kaneoProjectApi } from '@renderer/services/kaneoProject';

const useIntegration = (projectId: string | undefined, provider: KaneoIntegrationProvider) => {
  const { data, error, isLoading, mutate } = useSWR(
    projectId ? kaneoKeys.integration(projectId, provider) : null,
    () => kaneoProjectApi.integration.invoke({ projectId: projectId!, provider }),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
  return {
    integration: (data ?? undefined) as KaneoProjectIntegration | undefined,
    loading: isLoading,
    error,
    refresh: mutate,
  };
};

/** Project detail plus independently loaded provider integration status. */
export const useProjectIntegrations = (projectId?: string) => {
  const project = useSWR(
    projectId ? kaneoKeys.projectDetail(projectId) : null,
    () => kaneoProjectApi.project.invoke({ projectId: projectId! }),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
  const github = useIntegration(projectId, 'github');
  const gitlab = useIntegration(projectId, 'gitlab');
  const gitea = useIntegration(projectId, 'gitea');
  const appInfo = useSWR(
    projectId ? kaneoKeys.githubAppInfo(projectId) : null,
    () => kaneoProjectApi.githubAppInfo.invoke(),
    { revalidateOnFocus: true, shouldRetryOnError: false }
  );

  return {
    projectId,
    project: project.data as KaneoProject | undefined,
    projectLoading: project.isLoading,
    projectError: project.error,
    refreshProject: project.mutate,
    github: {
      ...github,
      integration: github.integration as KaneoGithubIntegration | undefined,
    },
    gitlab: {
      ...gitlab,
      integration: gitlab.integration as KaneoGitlabIntegration | undefined,
    },
    gitea: {
      ...gitea,
      integration: gitea.integration as KaneoGiteaIntegration | undefined,
    },
    githubAppInfo: appInfo.data as KaneoGithubAppInfo | undefined,
    githubAppInfoLoading: appInfo.isLoading,
    githubAppInfoError: appInfo.error,
    refreshGithubAppInfo: appInfo.mutate,
  };
};

export type ProjectIntegrationsState = ReturnType<typeof useProjectIntegrations>;
export type IntegrationQuery<T> = {
  integration: T | undefined;
  loading: boolean;
  error: unknown;
  refresh: () => Promise<T | null | undefined>;
};
