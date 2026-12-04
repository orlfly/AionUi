/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Dropdown,
  Empty,
  Input,
  Menu,
  Message,
  Modal,
  Select,
  Spin,
  Switch,
  Tag,
} from '@arco-design/web-react';
import { Delete, Edit, FolderOpen, MoreOne, Plus, Refresh, Search } from '@icon-park/react';
import type { KaneoProject, KaneoTeam } from '@/common/types/kaneoProjects';
import { kaneoErrorMessage, kaneoProjectApi } from '@renderer/services/kaneoProject';
import { useKaneoStatus } from './hooks/useKaneoStatus';
import { useKaneoProjects, useKaneoTeams } from './hooks/useKaneoProjects';
import ProjectDialog, { type ProjectFormValues } from './components/ProjectDialog';
import NotificationBell from './components/NotificationBell';

const ProjectsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { status, loading: statusLoading, refresh } = useKaneoStatus();
  const linked = status?.status === 'linked';
  const { teams, loading: teamsLoading } = useKaneoTeams(Boolean(linked));
  const [teamId, setTeamId] = useState<string | undefined>(
    () => localStorage.getItem('kaneo.projects.team') ?? undefined
  );
  const [includeArchived, setIncludeArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [dialogVisible, setDialogVisible] = useState(false);
  const [editing, setEditing] = useState<KaneoProject | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const ownedTeams = useMemo(() => teams.filter((team) => team.role === 'owner'), [teams]);
  const activeTeamId = teamId && teams.some((team) => team.id === teamId) ? teamId : undefined;
  const activeTeam = activeTeamId ? teams.find((team) => team.id === activeTeamId) : undefined;
  const canManageProjects = activeTeam?.role === 'owner';
  const {
    projects,
    loading,
    error,
    refresh: refreshProjects,
  } = useKaneoProjects(activeTeamId, includeArchived, Boolean(linked) && Boolean(activeTeamId));

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return projects;
    return projects.filter((project) =>
      [project.name, project.description, project.slug].filter(Boolean).join(' ').toLowerCase().includes(query)
    );
  }, [projects, search]);

  const handleSubmit = async (values: ProjectFormValues) => {
    setSubmitting(true);
    try {
      if (editing) {
        await kaneoProjectApi.updateProject.invoke({
          projectId: editing.id,
          name: values.name,
          description: values.description,
          icon: values.icon,
          slug: values.slug,
        });
      } else {
        await kaneoProjectApi.createProject.invoke({
          name: values.name,
          description: values.description,
          icon: values.icon,
          slug: values.slug,
          teamId: values.teamId,
        });
      }
      await refreshProjects();
      setDialogVisible(false);
      setEditing(null);
      Message.success(t('projects.list.saved'));
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchive = async (project: KaneoProject) => {
    try {
      if (project.archivedAt) {
        await kaneoProjectApi.unarchiveProject.invoke({ projectId: project.id });
      } else {
        await kaneoProjectApi.archiveProject.invoke({ projectId: project.id });
      }
      await refreshProjects();
    } catch (err) {
      Message.error(kaneoErrorMessage(err));
    }
  };

  const handleDelete = (project: KaneoProject) => {
    Modal.confirm({
      title: t('projects.list.deleteTitle'),
      content: t('projects.list.deleteConfirm', { name: project.name }),
      okButtonProps: { status: 'danger' },
      onOk: async () => {
        try {
          await kaneoProjectApi.deleteProject.invoke({ projectId: project.id });
          await refreshProjects();
          Message.success(t('projects.list.deleted'));
        } catch (err) {
          Message.error(kaneoErrorMessage(err));
          throw err;
        }
      },
    });
  };

  if (!linked) {
    return (
      <div className='flex size-full items-center justify-center px-24px'>
        <div className='flex max-w-420px flex-col items-center gap-12px text-center'>
          <div className='text-18px font-medium text-t-primary'>{t('common.kaneoLogin.title')}</div>
          <div className='text-13px text-t-secondary'>{t('common.kaneoLogin.subtitle')}</div>
          <Button type='primary' loading={statusLoading} onClick={() => navigate('/login')}>
            {t('common.kaneoLogin.signIn')}
          </Button>
          <Button type='text' onClick={() => void refresh()}>
            {t('common.refresh', { defaultValue: 'Refresh' })}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className='flex size-full min-h-0 flex-col'>
      <div className='flex flex-wrap items-center gap-12px border-b border-solid border-[var(--color-border-2)] px-20px py-16px md:px-32px'>
        <div className='min-w-0 flex-1'>
          <div className='text-20px font-medium text-t-primary'>{t('projects.title')}</div>
          <div className='mt-2px text-12px text-t-secondary'>
            {t('projects.description', { baseUrl: status?.baseUrl ?? '' })}
          </div>
        </div>
        <div className='flex flex-wrap items-center gap-8px'>
          {teams.length > 0 && (
            <Select
              className='w-180px'
              value={activeTeamId}
              loading={teamsLoading}
              placeholder={t('projects.list.selectTeam', { defaultValue: 'Select a team' })}
              onChange={(value) => {
                setTeamId(value);
                localStorage.setItem('kaneo.projects.team', value);
              }}
            >
              {teams.map((team: KaneoTeam) => (
                <Select.Option key={team.id} value={team.id}>
                  {team.name}
                  {team.role === 'owner'
                    ? ` (${t('team.directory.role.owner', { defaultValue: 'Owner' })})`
                    : ` (${t('team.directory.role.member', { defaultValue: 'Member' })})`}
                </Select.Option>
              ))}
            </Select>
          )}
          <Input
            className='w-200px'
            prefix={<Search size={14} />}
            placeholder={t('projects.list.search')}
            value={search}
            onChange={setSearch}
            allowClear
          />
          <label className='flex items-center gap-6px whitespace-nowrap text-12px text-t-secondary'>
            <Switch size='small' checked={includeArchived} onChange={setIncludeArchived} />
            {t('projects.list.showArchived')}
          </label>
          <NotificationBell enabled={Boolean(linked)} />
          <Button
            icon={<Refresh size={14} />}
            onClick={() => void refreshProjects()}
            loading={loading}
            aria-label={t('projects.list.refresh')}
          />
          <Button
            type='primary'
            icon={<Plus size={14} />}
            disabled={!canManageProjects}
            onClick={() => {
              setEditing(null);
              setDialogVisible(true);
            }}
          >
            {t('projects.list.new')}
          </Button>
        </div>
      </div>

      <div className='min-h-0 flex-1 overflow-y-auto px-20px py-20px md:px-32px'>
        {teams.length === 0 && !teamsLoading ? (
          <div className='mt-60px'>
            <Empty
              description={t('projects.list.noOwnedTeam', {
                defaultValue: 'Create a team before creating a project. Only team owners can create projects.',
              })}
              icon={<FolderOpen size={42} />}
            />
            <div className='mt-16px text-center'>
              <Button type='primary' onClick={() => navigate('/team-directory')}>
                {t('projects.list.manageTeams', { defaultValue: 'Manage teams' })}
              </Button>
            </div>
          </div>
        ) : !activeTeamId ? (
          <div className='mt-60px'>
            <Empty
              description={t('projects.list.selectTeamHint', {
                defaultValue: 'Select a team to view its projects.',
              })}
            />
          </div>
        ) : loading && !projects.length ? (
          <div className='flex h-240px items-center justify-center'>
            <Spin size={32} />
          </div>
        ) : error ? (
          <div className='mx-auto mt-40px max-w-520px'>
            <Empty description={kaneoErrorMessage(error)} />
            <div className='mt-12px text-center'>
              <Button onClick={() => void refreshProjects()}>{t('projects.list.retry')}</Button>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className='mt-60px'>
            <Empty
              description={search ? t('projects.list.noResults') : t('projects.list.empty')}
              icon={<FolderOpen size={42} />}
            />
            {canManageProjects ? (
              <div className='mt-16px text-center'>
                <Button
                  type='primary'
                  onClick={() => {
                    setEditing(null);
                    setDialogVisible(true);
                  }}
                >
                  {t('projects.list.new')}
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className='grid grid-cols-1 gap-12px sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'>
            {filtered.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onOpen={() => navigate(`/projects/${project.id}`)}
                onEdit={() => {
                  setEditing(project);
                  setDialogVisible(true);
                }}
                onArchive={() => void handleArchive(project)}
                onDelete={() => handleDelete(project)}
                canManage={canManageProjects}
              />
            ))}
          </div>
        )}
      </div>

      <ProjectDialog
        visible={dialogVisible}
        project={editing}
        teams={ownedTeams}
        defaultTeamId={activeTeamId}
        submitting={submitting}
        onCancel={() => {
          setDialogVisible(false);
          setEditing(null);
        }}
        onSubmit={handleSubmit}
      />
    </div>
  );
};

type ProjectCardProps = {
  project: KaneoProject;
  onOpen: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
  canManage: boolean;
};

const ProjectCard: React.FC<ProjectCardProps> = ({ project, onOpen, onEdit, onArchive, onDelete, canManage }) => {
  const { t } = useTranslation();
  const total = project.statistics?.totalTasks ?? 0;
  const completion = Math.round(project.statistics?.completionPercentage ?? 0);

  return (
    <div
      className='group flex cursor-pointer flex-col rounded-14px border border-solid border-[var(--color-border-2)] bg-[var(--color-bg-2)] p-16px transition-colors hover:border-[var(--color-primary-light-3)] hover:bg-[var(--color-fill-1)]'
      onClick={onOpen}
      role='button'
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') onOpen();
      }}
    >
      <div className='flex items-start gap-10px'>
        <span className='flex h-36px w-36px shrink-0 items-center justify-center rounded-10px bg-[var(--color-fill-2)] text-18px'>
          {project.icon || '📋'}
        </span>
        <div className='min-w-0 flex-1'>
          <div className='truncate text-15px font-medium text-t-primary'>{project.name}</div>
          <div className='mt-2px truncate text-12px text-t-secondary'>{project.slug}</div>
        </div>
        {canManage ? (
          <Dropdown
            droplist={
              <Menu
                onClickMenuItem={(key) => {
                  if (key === 'edit') onEdit();
                  if (key === 'archive') onArchive();
                  if (key === 'delete') onDelete();
                }}
              >
                <Menu.Item key='edit'>
                  <Edit size={14} /> {t('projects.list.edit')}
                </Menu.Item>
                <Menu.Item key='archive'>
                  <FolderOpen size={14} />{' '}
                  {project.archivedAt ? t('projects.list.unarchive') : t('projects.list.archive')}
                </Menu.Item>
                <Menu.Item key='delete'>
                  <Delete size={14} /> {t('projects.list.delete')}
                </Menu.Item>
              </Menu>
            }
            trigger='click'
            position='br'
          >
            <Button
              type='text'
              size='small'
              icon={<MoreOne size={16} />}
              aria-label={t('projects.list.more')}
              onClick={(event) => event.stopPropagation()}
            />
          </Dropdown>
        ) : null}
      </div>

      <div className='mt-12px line-clamp-2 min-h-36px text-12px leading-18px text-t-secondary'>
        {project.description || t('projects.list.noDescription')}
      </div>

      <div className='mt-14px flex items-center justify-between gap-8px'>
        <div className='flex items-center gap-6px text-12px text-t-secondary'>
          <span>{t('projects.list.taskCount', { count: total })}</span>
          {project.archivedAt && <Tag size='small'>{t('projects.list.archived')}</Tag>}
        </div>
        <span className='text-12px font-medium text-[rgb(var(--primary-6))]'>{completion}%</span>
      </div>
      <div className='mt-6px h-4px w-full overflow-hidden rounded-4px bg-[var(--color-fill-2)]'>
        <div
          className='h-full rounded-4px bg-[rgb(var(--primary-6))] transition-all'
          style={{ width: `${Math.min(100, Math.max(0, completion))}%` }}
        />
      </div>
    </div>
  );
};

export default ProjectsPage;
