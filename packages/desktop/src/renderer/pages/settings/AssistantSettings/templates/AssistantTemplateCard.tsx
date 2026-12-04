/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Assistant, AssistantTemplate } from '@/common/types/agent/assistantTypes';
import ThemedLogo from '@/renderer/components/agent/ThemedLogo';
import { resolveAvatarImageSrc } from '../assistantUtils';
import RuntimeBadge from '../home/RuntimeBadge';
import { Button, Switch, Tag, Typography } from '@arco-design/web-react';
import { FolderOpen, Plus, Robot } from '@icon-park/react';
import React from 'react';
import { useTranslation } from 'react-i18next';

type AssistantTemplateCardProps = {
  template: AssistantTemplate;
  instances: Assistant[];
  localeKey: string;
  onCreate: (template: AssistantTemplate) => void;
  onOpenInstance: (assistantId: string) => void;
  onStartInstanceChat: (assistantId: string) => void;
  onToggleInstance: (assistantId: string, enabled: boolean) => void;
};

const templateName = (template: AssistantTemplate, localeKey: string): string =>
  template.name_i18n?.[localeKey] || template.name;

const templateDescription = (template: AssistantTemplate, localeKey: string): string =>
  template.description_i18n?.[localeKey] || template.description || '';

const AssistantTemplateCard: React.FC<AssistantTemplateCardProps> = ({
  template,
  instances,
  localeKey,
  onCreate,
  onOpenInstance,
  onStartInstanceChat,
  onToggleInstance,
}) => {
  const { t } = useTranslation();
  const name = templateName(template, localeKey);
  const avatarImage = resolveAvatarImageSrc(template.avatar);

  return (
    <div
      data-testid={`assistant-template-${template.id}`}
      className='flex flex-col gap-10px rounded-12px border border-border-2 bg-base p-14px transition-all duration-180 hover:border-border-1'
    >
      <div className='flex items-start gap-12px'>
        <span className='flex h-40px w-40px shrink-0 items-center justify-center rounded-10px bg-fill-2 text-20px'>
          {avatarImage ? (
            <ThemedLogo src={avatarImage} alt='' className='h-24px w-24px object-contain' />
          ) : template.avatar ? (
            template.avatar
          ) : (
            <Robot size='20' />
          )}
        </span>
        <div className='min-w-0 flex-1'>
          <div className='flex min-w-0 items-center gap-6px'>
            <Typography.Text className='truncate text-14px font-medium text-t-primary'>{name}</Typography.Text>
            <Tag size='small' color={template.source === 'kaneo' ? 'arcoblue' : 'gray'} className='flex-shrink-0'>
              {template.source === 'kaneo'
                ? t('settings.assistantTemplateSourceKaneo', { defaultValue: 'Kaneo role' })
                : t('settings.assistantTemplateSourceOfficial', { defaultValue: 'Official' })}
            </Tag>
          </div>
          <Typography.Paragraph
            className='!mb-0 !mt-4px text-12px leading-18px text-t-secondary'
            ellipsis={{ rows: 2 }}
          >
            {templateDescription(template, localeKey)}
          </Typography.Paragraph>
        </div>
      </div>

      <div className='flex flex-wrap items-center gap-6px text-11px text-t-tertiary'>
        <span>
          {t('settings.assistantTemplateSkills', {
            defaultValue: '{{count}} skills',
            count: template.skills?.length ?? 0,
          })}
        </span>
        {template.role ? <span>· {template.role}</span> : null}
        <span>
          ·{' '}
          {t('settings.assistantTemplateInstances', {
            defaultValue: '{{count}} assistants',
            count: instances.length,
          })}
        </span>
      </div>

      {instances.length > 0 ? (
        <div className='flex flex-col gap-6px rounded-10px bg-fill-1 p-8px'>
          {instances.map((assistant) => (
            <div
              key={assistant.id}
              data-testid={`template-instance-${assistant.id}`}
              className='flex items-center gap-8px'
            >
              <Button
                type='text'
                className='!h-auto !min-w-0 !flex-1 !justify-start !p-0 !text-left'
                onClick={() => onStartInstanceChat(assistant.id)}
              >
                <span className='block truncate text-12px font-medium text-t-primary'>{assistant.name}</span>
                <span
                  className='flex items-center gap-4px truncate text-10px text-t-tertiary'
                  title={assistant.workspace}
                >
                  <FolderOpen size='11' />
                  <span className='truncate'>{assistant.workspace || '—'}</span>
                </span>
              </Button>
              <Switch
                size='small'
                checked={assistant.enabled !== false}
                onChange={(checked) => onToggleInstance(assistant.id, checked)}
              />
              <Button size='mini' type='text' onClick={() => onOpenInstance(assistant.id)}>
                {t('common.settings', { defaultValue: 'Settings' })}
              </Button>
            </div>
          ))}
        </div>
      ) : null}

      <div className='flex items-center justify-between gap-8px'>
        {instances[0] ? <RuntimeBadge assistant={instances[0]} /> : <span />}
        <Button
          data-testid={`assistant-template-create-${template.id}`}
          size='small'
          type='primary'
          icon={<Plus size='14' />}
          onClick={() => onCreate(template)}
        >
          {t('settings.assistantTemplateCreate', { defaultValue: 'Create assistant' })}
        </Button>
      </div>
    </div>
  );
};

export default AssistantTemplateCard;
