import { ipcBridge } from '@/common';
import { isElectronDesktop } from '@/renderer/utils/platform';
import { Down, FolderOpen, Terminal } from '@icon-park/react';
import { Button, Dropdown, Tooltip } from '@arco-design/web-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * 只保留两个拉起外部程序的方式：终端与文件管理器。
 *
 * VS Code 与内置浏览器已从下拉菜单移除：VS Code 是否安装因机器而异，装不上时
 * 菜单项会被隐藏，导致不同用户的下拉内容不一致；内置浏览器与"打开工作区文件夹"
 * 语义无关，更适合由预览面板自身入口打开。
 *
 * Only two external launchers remain: Terminal and File Explorer. VS Code and the
 * in-app browser were removed from this menu — VS Code availability varies per
 * machine, so the menu contents differed between users, and the in-app browser is
 * unrelated to "open the workspace folder" and has its own entry in the preview
 * panel.
 */
type ToolType = 'terminal' | 'explorer';

interface ToolOption {
  key: ToolType;
  label: string;
  icon: React.ReactNode;
  available: boolean;
}

interface WorkspaceOpenButtonProps {
  workspacePath: string;
  /**
   * Authoritative flag from `conversation.extra.is_temporary_workspace`.
   * External shell tools are hidden for temp workspaces (there is no meaningful
   * project folder to open), so the button renders nothing in that case.
   */
  isTemporary: boolean;
}

const STORAGE_KEY = 'workspace-open-preference';

/**
 * Workspace Open Button — opens the workspace with various tools.
 *
 * Covers Terminal / File Explorer and remembers the user's last choice so the
 * main button repeats it.
 */
const WorkspaceOpenButton: React.FC<WorkspaceOpenButtonProps> = ({ workspacePath, isTemporary }) => {
  const { t } = useTranslation();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [preferredTool, setPreferredTool] = useState<ToolType | null>(null);

  // Load the preferred tool. A stored preference from an older build may name a
  // tool this menu no longer offers; the `availableOptions` fallback below then
  // picks the first remaining tool instead.
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY) as ToolType | null;
    if (saved) setPreferredTool(saved);
  }, []);

  const handleOpenWith = useCallback(
    async (tool: ToolType) => {
      try {
        await ipcBridge.shell.openFolderWith.invoke({ folder_path: workspacePath, tool });
        // Save preference
        localStorage.setItem(STORAGE_KEY, tool);
        setPreferredTool(tool);
      } catch (error) {
        console.error(`[WorkspaceOpenButton] Failed to open folder with ${tool}:`, error);
      }
      setDropdownOpen(false);
    },
    [workspacePath]
  );

  // Build dropdown options. Temp workspaces have no project folder, so nothing
  // remains and the button hides itself.
  const toolOptions: ToolOption[] = useMemo(
    () => [
      {
        key: 'terminal',
        label: t('conversation.workspace.openWith.terminal', { defaultValue: 'Terminal' }),
        icon: <Terminal size={16} />,
        available: !isTemporary,
      },
      {
        key: 'explorer',
        label: t('conversation.workspace.openWith.explorer', { defaultValue: 'File Explorer' }),
        icon: <FolderOpen size={16} />,
        available: !isTemporary,
      },
    ],
    [t, isTemporary]
  );

  // Filter only available tools
  const availableOptions = useMemo(() => toolOptions.filter((opt) => opt.available), [toolOptions]);

  // Determine current tool: preferred > first available. The hooks below must run
  // before the "nothing available" early return (hook order), so this stays safe
  // for a temporary workspace, where the option list is empty.
  const currentTool: ToolType = useMemo(() => {
    if (preferredTool && availableOptions.some((opt) => opt.key === preferredTool)) {
      return preferredTool;
    }
    return availableOptions[0]?.key ?? 'terminal';
  }, [preferredTool, availableOptions]);

  // Get current icon based on selected tool
  const currentIcon = useMemo(() => {
    switch (currentTool) {
      case 'explorer':
        return <FolderOpen size={16} />;
      case 'terminal':
      default:
        return <Terminal size={16} />;
    }
  }, [currentTool]);

  const tooltipContent = t('conversation.workspace.openWorkspace', { defaultValue: 'Open workspace folder' });

  // Don't render in WebUI/browser mode: shell tools would run on the server with
  // no visible feedback.
  if (!isElectronDesktop()) return null;

  // 临时工作区没有可打开的项目文件夹：不渲染，避免留下点了没反应的按钮
  // Temp workspace has no project folder: render nothing rather than a button that
  // does nothing when clicked.
  if (availableOptions.length === 0) return null;

  const dropdownList = (
    <div className='workspace-open-dropdown p-4px'>
      {availableOptions.map((option, index) => (
        <React.Fragment key={option.key}>
          {index > 0 && <div className='my-4px mx-8px h-1px bg-[var(--color-border-2)]' />}
          <div
            className={`workspace-open-dropdown-item flex items-center gap-8px px-12px py-8px cursor-pointer hover:bg-[var(--color-fill-2)] rounded-4px transition-colors ${
              currentTool === option.key ? 'bg-[var(--color-fill-2)]' : ''
            }`}
            onClick={() => handleOpenWith(option.key)}
          >
            <span className='flex items-center justify-center w-20px h-20px'>{option.icon}</span>
            <span className='text-14px'>{option.label}</span>
            {currentTool === option.key && <span className='ms-auto text-12px text-[var(--color-text-3)]'>✓</span>}
          </div>
        </React.Fragment>
      ))}
    </div>
  );

  return (
    <div className='workspace-open-button flex items-center'>
      <Tooltip content={tooltipContent} mini position='br'>
        <Button
          type='text'
          size='small'
          className='workspace-open-button__btn flex items-center gap-4px ps-8px pe-4px'
          onClick={() => handleOpenWith(currentTool)}
        >
          {currentIcon}
        </Button>
      </Tooltip>

      <Dropdown
        trigger='click'
        position='br'
        popupVisible={dropdownOpen}
        onVisibleChange={setDropdownOpen}
        droplist={dropdownList}
      >
        <Button
          type='text'
          size='small'
          className='workspace-open-button__dropdown-btn ps-2px pe-4px'
          style={{ marginInlineStart: '-4px' }}
        >
          <Down size={12} className={`transition-transform duration-200 ${dropdownOpen ? 'rotate-180' : ''}`} />
        </Button>
      </Dropdown>
    </div>
  );
};

export default WorkspaceOpenButton;
