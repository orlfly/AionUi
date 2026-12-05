import React, { Suspense } from 'react';
import { HashRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import AppLoader from '@renderer/components/layout/AppLoader';
import DocumentTitle from '@renderer/components/layout/DocumentTitle';
import AdminGuard from '@renderer/pages/settings/UserManagement/AdminGuard';
import { useCrossSessionRateLimitNotice } from '@/renderer/hooks/system/useCrossSessionRateLimitNotice';
import { KANEO_PROJECTS_ENABLED, TEAM_MODE_ENABLED } from '@/common/config/constants';
import { useAuth } from '@renderer/hooks/context/AuthContext';
const LoginPage = React.lazy(() => import('@renderer/pages/login/LoginPage'));
const Conversation = React.lazy(() => import('@renderer/pages/conversation'));
const Guid = React.lazy(() => import('@renderer/pages/guid'));
const AgentSettings = React.lazy(() => import('@renderer/pages/settings/AgentSettings'));
const AgentRepairPage = React.lazy(() => import('@renderer/pages/settings/AgentSettings/AgentRepairPage'));
const AssistantSettings = React.lazy(() => import('@renderer/pages/settings/AssistantSettings'));
const SkillsSettings = React.lazy(() => import('@renderer/pages/settings/SkillsSettings/SkillsHubSettings'));
const SkillDetailPage = React.lazy(() => import('@renderer/pages/settings/SkillsSettings/SkillDetailPage'));
const ToolsSettings = React.lazy(() => import('@renderer/pages/settings/ToolsSettings'));
const AppearanceSettings = React.lazy(() => import('@renderer/pages/settings/AppearanceSettings'));
const ModeSettings = React.lazy(() => import('@renderer/pages/settings/ModeSettings'));
const SystemSettings = React.lazy(() => import('@renderer/pages/settings/SystemSettings'));
const WebuiSettings = React.lazy(() => import('@renderer/pages/settings/WebuiSettings'));
const UserManagementSettings = React.lazy(() => import('@renderer/pages/settings/UserManagement'));
const PetSettings = React.lazy(() => import('@renderer/pages/settings/PetSettings'));
const ArchivedSettings = React.lazy(() => import('@renderer/pages/settings/ArchivedSettings'));
const ExtensionSettingsPage = React.lazy(() => import('@renderer/pages/settings/ExtensionSettingsPage'));
const ComponentsShowcase = React.lazy(() => import('@renderer/pages/TestShowcase'));
const ScheduledTasksPage = React.lazy(() => import('@renderer/pages/cron/ScheduledTasksPage'));
const TaskDetailPage = React.lazy(() => import('@renderer/pages/cron/ScheduledTasksPage/TaskDetailPage'));
const TeamIndex = React.lazy(() => import('@renderer/pages/team'));
const TeamDirectoryPage = React.lazy(() => import('@renderer/pages/teamDirectory/TeamDirectoryPage'));
const KaneoTeamDetailPage = React.lazy(() => import('@renderer/pages/teamDirectory/KaneoTeamDetailPage'));
const ProjectsPage = React.lazy(() => import('@renderer/pages/projects/ProjectsPage'));
const ProjectWorkspacePage = React.lazy(() => import('@renderer/pages/projects/ProjectWorkspacePage'));
const ProjectSettingsPage = React.lazy(() => import('@renderer/pages/projects/ProjectSettingsPage'));

const withRouteFallback = (Component: React.LazyExoticComponent<React.ComponentType>) => (
  <Suspense fallback={<AppLoader />}>
    <Component />
  </Suspense>
);

/**
 * Legacy `/settings/capabilities?tab=tools` deep links now map to the standalone
 * Tools page; everything else (skills tab or no tab) lands on the Skills page.
 */
const CapabilitiesRedirect: React.FC = () => {
  const { search } = useLocation();
  const tab = new URLSearchParams(search).get('tab');
  return <Navigate to={tab === 'tools' ? '/settings/tools' : '/settings/skills'} replace />;
};

const PanelRoute: React.FC<{ layout: React.ReactElement }> = ({ layout }) => {
  useCrossSessionRateLimitNotice();

  return (
    <HashRouter>
      <DocumentTitle />
      <Routes>
        <Route path='/login' element={withRouteFallback(LoginPage)} />
        <Route element={<AuthGate />}>
          <Route element={layout}>
            <Route index element={<Navigate to='/guid' replace />} />
            <Route path='/guid' element={withRouteFallback(Guid)} />
            <Route path='/conversation/:id' element={withRouteFallback(Conversation)} />
            <Route
              path='/team/:id'
              element={TEAM_MODE_ENABLED ? withRouteFallback(TeamIndex) : <Navigate to='/guid' replace />}
            />
            <Route path='/team-directory' element={withRouteFallback(TeamDirectoryPage)} />
            <Route path='/team-directory/:id' element={withRouteFallback(KaneoTeamDetailPage)} />
            <Route path='/settings/model' element={withRouteFallback(ModeSettings)} />
            <Route path='/assistants' element={withRouteFallback(AssistantSettings)} />
            {/* Assistants moved out of Settings to a top-level entry; keep a redirect
              so old deep links / back-nav still land on the new page. */}
            <Route path='/settings/assistants' element={<Navigate to='/assistants' replace />} />
            <Route path='/settings/agent' element={withRouteFallback(AgentSettings)} />
            <Route path='/settings/agent/:id/repair' element={withRouteFallback(AgentRepairPage)} />
            {/* Skills and Tools are top-level settings entries. */}
            <Route path='/settings/skills' element={withRouteFallback(SkillsSettings)} />
            <Route path='/settings/skills/import-history' element={withRouteFallback(SkillsSettings)} />
            <Route path='/settings/skills/detail/:skillName' element={withRouteFallback(SkillDetailPage)} />
            <Route path='/settings/tools' element={withRouteFallback(ToolsSettings)} />
            {/* Legacy routes — the previous combined "Capabilities" page is now two pages. */}
            <Route path='/settings/capabilities' element={<CapabilitiesRedirect />} />
            <Route
              path='/settings/capabilities/skills/import-history'
              element={<Navigate to='/settings/skills/import-history' replace />}
            />
            <Route path='/settings/skills-hub' element={<Navigate to='/settings/skills' replace />} />
            <Route path='/settings/appearance' element={withRouteFallback(AppearanceSettings)} />
            <Route path='/settings/display' element={<Navigate to='/settings/appearance' replace />} />
            <Route path='/settings/webui' element={withRouteFallback(WebuiSettings)} />
            <Route
              path='/settings/users'
              element={<AdminGuard>{withRouteFallback(UserManagementSettings)}</AdminGuard>}
            />
            <Route path='/settings/pet' element={withRouteFallback(PetSettings)} />
            <Route path='/settings/archived' element={withRouteFallback(ArchivedSettings)} />
            <Route path='/settings/system' element={withRouteFallback(SystemSettings)} />
            <Route path='/settings/about' element={withRouteFallback(SystemSettings)} />
            <Route path='/settings/ext/:tabId' element={withRouteFallback(ExtensionSettingsPage)} />
            <Route path='/settings' element={<Navigate to='/settings/agent' replace />} />
            <Route path='/test/components' element={withRouteFallback(ComponentsShowcase)} />
            <Route path='/scheduled' element={withRouteFallback(ScheduledTasksPage)} />
            <Route path='/scheduled/:job_id' element={withRouteFallback(TaskDetailPage)} />
            <Route
              path='/projects'
              element={KANEO_PROJECTS_ENABLED ? withRouteFallback(ProjectsPage) : <Navigate to='/guid' replace />}
            />
            <Route
              path='/projects/:projectId'
              element={
                KANEO_PROJECTS_ENABLED ? withRouteFallback(ProjectWorkspacePage) : <Navigate to='/guid' replace />
              }
            />
            <Route
              path='/projects/:projectId/settings'
              element={
                KANEO_PROJECTS_ENABLED ? withRouteFallback(ProjectSettingsPage) : <Navigate to='/guid' replace />
              }
            />
            <Route
              path='/projects/:projectId/tasks/:taskId'
              element={
                KANEO_PROJECTS_ENABLED ? withRouteFallback(ProjectWorkspacePage) : <Navigate to='/guid' replace />
              }
            />
            <Route path='*' element={<Navigate to='/guid' replace />} />
          </Route>
        </Route>
      </Routes>
    </HashRouter>
  );
};

/** Redirect unauthenticated sessions to the Kaneo login screen. */
const AuthGate: React.FC = () => {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'checking') return <AppLoader />;
  if (status === 'unauthenticated') return <Navigate to='/login' state={{ from: location }} replace />;
  return <Outlet />;
};

export default PanelRoute;
