/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { EditOne, FolderClose, Peoples, Plus, Pushpin, Right } from '@icon-park/react';
import { Input, Message, Modal, Spin, Tag, Tooltip } from '@arco-design/web-react';
import classNames from 'classnames';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useSWRConfig } from 'swr';
import { iconColors } from '@renderer/styles/colors';
import { cleanupSiderTooltips } from '@renderer/utils/ui/siderTooltip';
import { blurActiveElement } from '@renderer/utils/ui/focus';
import { useTeamDirectory } from '@renderer/pages/team/hooks/useTeamDirectory';
import { useSiderTeamBadges } from '@renderer/pages/team/hooks/useSiderTeamBadges';
import TeamCreateModal from '@renderer/pages/team/components/TeamCreateModal';
import { kaneoProjectApi, kaneoErrorMessage } from '@renderer/services/kaneoProject/api';
import { ipcBridge } from '@/common';
import SiderItem from './SiderItem';
import type { SiderMenuItem } from './SiderItem';
import { useSiderTeamRunning } from './useSiderTeamRunning';

const TEAM_PINNED_KEY = 'team-pinned-ids';

type SiderTooltipProps = React.ComponentProps<typeof Tooltip>;

interface TeamSiderSectionProps {
  collapsed: boolean;
  pathname: string;
  siderTooltipProps: Partial<SiderTooltipProps>;
  onSessionClick?: () => void;
}

const TeamSiderSection: React.FC<TeamSiderSectionProps> = ({
  collapsed,
  pathname,
  siderTooltipProps,
  onSessionClick,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { entries: directoryEntries, error: directoryError, localTeams: teams, refresh: refreshTeams } =
    useTeamDirectory();
  const teamBadgeCounts = useSiderTeamBadges(teams);
  const isTeamRunning = useSiderTeamRunning(teams);
  const { mutate: globalMutate } = useSWRConfig();

  const [createTeamVisible, setCreateTeamVisible] = useState(false);
  const [expanded, setExpanded] = useState<boolean>(() => localStorage.getItem('team-section-expanded') === 'true');
  useEffect(() => {
    localStorage.setItem('team-section-expanded', String(expanded));
  }, [expanded]);

  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(TEAM_PINNED_KEY) ?? '[]') as string[];
    } catch {
      return [];
    }
  });

  const togglePin = useCallback((id: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      localStorage.setItem(TEAM_PINNED_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const [renameVisible, setRenameVisible] = useState(false);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renameLoading, setRenameLoading] = useState(false);

  const handleRenameConfirm = useCallback(async () => {
    if (!renameId || !renameName.trim()) return;
    setRenameLoading(true);
    try {
      await kaneoProjectApi.updateTeam.invoke({ teamId: renameId, name: renameName.trim() });
      await ipcBridge.team.renameTeam.invoke({ id: renameId, name: renameName.trim() });
      await refreshTeams();
      await globalMutate(`team/${renameId}`);
      Message.success(t('team.sider.renameSuccess'));
      setRenameVisible(false);
      setRenameId(null);
      setRenameName('');
    } catch (err) {
      console.error('Failed to rename team:', err);
      Message.error(kaneoErrorMessage(err) || t('team.sider.rename'));
    } finally {
      setRenameLoading(false);
    }
  }, [globalMutate, refreshTeams, renameId, renameName, t]);

  const sortedEntries = useMemo(() => {
    const pinned = directoryEntries.filter((team) => pinnedIds.includes(team.id));
    const unpinned = directoryEntries.filter((team) => !pinnedIds.includes(team.id));
    return [...pinned, ...unpinned];
  }, [directoryEntries, pinnedIds]);

  const handleTeamClick = useCallback(
    (team_id: string) => {
      cleanupSiderTooltips();
      blurActiveElement();
      Promise.resolve(navigate(`/team/${team_id}`)).catch(console.error);
      if (onSessionClick) onSessionClick();
    },
    [navigate, onSessionClick]
  );

  const handleEntryClick = useCallback(
    (entry: (typeof directoryEntries)[number]) => {
      if (entry.role === 'owner' && entry.localTeam) {
        handleTeamClick(entry.id);
        return;
      }
      cleanupSiderTooltips();
      blurActiveElement();
      Promise.resolve(navigate(`/team-directory/${entry.id}`)).catch(console.error);
      if (onSessionClick) onSessionClick();
    },
    [directoryEntries, handleTeamClick, navigate, onSessionClick]
  );

  // Archive-first: teams are archived (not hard-deleted) from the sider. The
  // backend team list excludes archived rows, so the refresh drops it here;
  // the archive page in Settings picks it up for restore or permanent delete.
  const handleArchiveTeam = useCallback(
    async (team_id: string) => {
      try {
        await kaneoProjectApi.archiveTeam.invoke({ teamId: team_id });
        await ipcBridge.sidebar.archive.invoke({ item_type: 'team', item_id: team_id });
        await refreshTeams();
        Message.success(t('team.sider.archiveSuccess'));
        if (window.location.hash.includes(`/team/${team_id}`)) {
          window.location.hash = '#/';
        }
      } catch (err) {
        console.error('Failed to archive team:', err);
        Message.error(kaneoErrorMessage(err) || t('team.sider.archiveFailed'));
      }
    },
    [refreshTeams, t]
  );

  const handleDeleteTeam = useCallback(
    (team_id: string, name: string) => {
      Modal.confirm({
        title: t('team.sider.deleteConfirm'),
        content: `${name} — ${t('team.sider.deleteConfirmContent')}`,
        okText: t('team.sider.deleteOk'),
        cancelText: t('team.sider.deleteCancel'),
        okButtonProps: { status: 'danger' },
        onOk: async (): Promise<void> => {
          try {
            await kaneoProjectApi.deleteTeam.invoke({ teamId: team_id });
            await refreshTeams();
            Message.success(t('team.sider.deleteSuccess'));
            if (window.location.hash.includes('/team/')) {
              window.location.hash = '#/';
            }
          } catch (error) {
            Message.error(kaneoErrorMessage(error) || t('team.sider.deleteFailed'));
            throw error;
          }
        },
      });
    },
    [refreshTeams, t]
  );

  return (
    <>
      {collapsed ? (
        sortedEntries.length > 0 && (
          <div className='shrink-0 flex flex-col gap-2px'>
            {sortedEntries.map((entry) => {
              const isActive =
                pathname.startsWith(`/team/${entry.id}`) || pathname.startsWith(`/team-directory/${entry.id}`);
              const isRunning = Boolean(entry.localTeam) && isTeamRunning(entry.id);
              return (
                <Tooltip key={entry.id} {...siderTooltipProps} content={entry.name} position='right'>
                  <div
                    data-testid={`collapsed-team-item-${entry.id}`}
                    className={classNames(
                      'relative w-full h-40px flex items-center justify-center cursor-pointer transition-colors rd-8px',
                      isActive ? '!bg-active' : 'hover:bg-fill-3 active:bg-fill-4'
                    )}
                    onClick={() => handleEntryClick(entry)}
                  >
                    {isRunning ? (
                      <span
                        data-testid={`collapsed-team-spinner-${entry.id}`}
                        className='flex items-center justify-center'
                      >
                        <Spin size={16} />
                      </span>
                    ) : (
                      <Peoples
                        data-testid={`collapsed-team-icon-${entry.id}`}
                        data-icon-fill={iconColors.primary}
                        theme='outline'
                        size='16'
                        fill={iconColors.primary}
                        style={{ lineHeight: 0 }}
                      />
                    )}
                    {(teamBadgeCounts.get(entry.id) ?? 0) > 0 && (
                      <span
                        className='absolute top-4px end-4px w-18px h-18px rounded-full text-10px font-bold flex items-center justify-center leading-none bg-danger-6 text-white'
                        style={{ lineHeight: 1 }}
                      >
                        {(teamBadgeCounts.get(entry.id) ?? 0) > 99 ? '99+' : teamBadgeCounts.get(entry.id)}
                      </span>
                    )}
                  </div>
                </Tooltip>
              );
            })}
          </div>
        )
      ) : (
        <div className='shrink-0 flex flex-col gap-2px'>
          <div
            className='group/label sider-section-label flex items-center px-12px h-28px select-none sticky top-0 z-10 mt-8px cursor-pointer'
            data-testid='team-section-toggle'
            onClick={() => setExpanded((v) => !v)}
          >
            <span className='text-14px text-t-tertiary sider-section-title group-hover/label:text-t-primary transition-colors font-[500] leading-none'>
              {t('team.sider.title')}
            </span>
            <span className='ms-2px flex items-center justify-center opacity-0 group-hover/label:opacity-100 transition-opacity text-t-tertiary shrink-0'>
              <Right
                theme='outline'
                size={12}
                className={classNames('transition-transform duration-150', { 'rotate-90': expanded })}
              />
            </span>
            {/* [E2E SYNC] data-testid="team-create-btn" 是 E2E 测试的入口 selector，不得删除或重命名。
                如需修改，必须同步更新 tests/e2e/cases/teams/team-create.e2e.ts。 */}
            <Tooltip content={t('team.sider.createTeam')} position='top'>
              <div
                data-testid='team-create-btn'
                aria-disabled={Boolean(directoryError)}
                className={classNames(
                  'ms-auto -me-4px size-20px rd-4px flex items-center justify-center transition-all shrink-0 text-t-secondary',
                  directoryError
                    ? 'cursor-not-allowed opacity-40'
                    : 'hover:bg-fill-4 cursor-pointer hover:text-t-primary'
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  if (directoryError) return;
                  setCreateTeamVisible(true);
                }}
              >
                <Plus
                  theme='outline'
                  size='14'
                  fill='currentColor'
                  className='block leading-none'
                  style={{ lineHeight: 0 }}
                />
              </div>
            </Tooltip>
          </div>
          {expanded && directoryError ? (
            <SiderItem
              icon={<Peoples theme='outline' size='16' fill='currentColor' style={{ lineHeight: 0 }} />}
              name={t('team.sider.loadError')}
              onClick={() => void refreshTeams()}
            />
          ) : null}
          {expanded &&
            sortedEntries.map((entry) => {
              const isPinned = pinnedIds.includes(entry.id);
              const isOwner = entry.role === 'owner';
              const menuItems: SiderMenuItem[] = [
                {
                  key: 'pin',
                  icon: <Pushpin theme='outline' size='14' />,
                  label: isPinned ? t('team.sider.unpin') : t('team.sider.pin'),
                },
                ...(isOwner
                  ? [
                      {
                        key: 'rename',
                        icon: <EditOne theme='outline' size='14' />,
                        label: t('team.sider.rename'),
                      },
                      {
                        key: 'archive',
                        icon: <FolderClose theme='outline' size='14' />,
                        label: t('team.sider.archive'),
                      },
                      {
                        key: 'delete',
                        icon: <FolderClose theme='outline' size='14' />,
                        label: t('team.sider.delete'),
                        danger: true,
                      },
                    ]
                  : []),
              ];
              const teamBadge = entry.localTeam ? (teamBadgeCounts.get(entry.id) ?? 0) : 0;
              const isRunning = Boolean(entry.localTeam) && isTeamRunning(entry.id);
              return (
                <div key={entry.id} className='relative group'>
                  <SiderItem
                    icon={
                      isRunning ? (
                        <span data-testid={`team-spinner-${entry.id}`} className='flex items-center justify-center'>
                          <Spin size={16} />
                        </span>
                      ) : (
                        <Peoples
                          data-testid={`team-icon-${entry.id}`}
                          theme='outline'
                          size='16'
                          fill='currentColor'
                          style={{ lineHeight: 0 }}
                        />
                      )
                    }
                    name={entry.name}
                    nameSuffix={
                      <Tag size='small' color={isOwner ? 'arcoblue' : 'gray'}>
                        {isOwner
                          ? t('team.directory.role.owner', { defaultValue: 'Owner' })
                          : t('team.directory.role.member', { defaultValue: 'Member' })}
                      </Tag>
                    }
                    selected={
                      pathname.startsWith(`/team/${entry.id}`) ||
                      pathname.startsWith(`/team-directory/${entry.id}`)
                    }
                    pinned={isPinned && !isRunning}
                    menuItems={menuItems}
                    onMenuAction={(key) => {
                      if (key === 'pin') {
                        togglePin(entry.id);
                      } else if (key === 'rename' && isOwner) {
                        setRenameId(entry.id);
                        setRenameName(entry.name);
                        setRenameVisible(true);
                      } else if (key === 'archive' && isOwner) {
                        void handleArchiveTeam(entry.id);
                      } else if (key === 'delete' && isOwner) {
                        handleDeleteTeam(entry.id, entry.name);
                      }
                    }}
                    onClick={() => handleEntryClick(entry)}
                  />
                  {teamBadge > 0 && (
                    <span
                      className='absolute end-11px top-1/2 -translate-y-1/2 w-18px h-18px rounded-full text-10px font-bold flex items-center justify-center pointer-events-none z-10 group-hover:hidden bg-danger-6 text-white'
                      style={{ lineHeight: 1 }}
                    >
                      {teamBadge > 99 ? '99+' : teamBadge}
                    </span>
                  )}
                </div>
              );
            })}
          {expanded && (
            <SiderItem
              icon={<Peoples theme='outline' size='16' fill='currentColor' style={{ lineHeight: 0 }} />}
              name={t('team.directory.manage', { defaultValue: 'Team management' })}
              selected={pathname.startsWith('/team-directory')}
              onClick={() => {
                cleanupSiderTooltips();
                blurActiveElement();
                Promise.resolve(navigate('/team-directory')).catch(console.error);
                if (onSessionClick) onSessionClick();
              }}
            />
          )}
        </div>
      )}
      <TeamCreateModal
        visible={createTeamVisible}
        onClose={() => setCreateTeamVisible(false)}
        onCreated={(team) => {
          void refreshTeams();
          Promise.resolve(navigate(`/team/${team.id}`)).catch(console.error);
        }}
      />
      <Modal
        title={t('team.sider.renameTitle')}
        visible={renameVisible}
        onOk={() => void handleRenameConfirm()}
        onCancel={() => {
          setRenameVisible(false);
          setRenameId(null);
          setRenameName('');
        }}
        okText={t('team.sider.renameOk')}
        cancelText={t('team.sider.renameCancel')}
        confirmLoading={renameLoading}
        okButtonProps={{ disabled: !renameName.trim() }}
        style={{ borderRadius: '12px' }}
        alignCenter
        getPopupContainer={() => document.body}
      >
        <Input
          autoFocus
          value={renameName}
          onChange={setRenameName}
          onPressEnter={() => void handleRenameConfirm()}
          placeholder={t('team.sider.renamePlaceholder')}
          allowClear
        />
      </Modal>
    </>
  );
};

export default TeamSiderSection;
