/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Assistant, AssistantTemplate } from '@/common/types/agent/assistantTypes';
import { Alert, Button, Empty, Spin, Typography } from '@arco-design/web-react';
import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import AssistantTemplateCard from './AssistantTemplateCard';
import TemplateCreateModal from './TemplateCreateModal';
import type { AssistantTemplatesController } from '../useAssistantTemplates';

type TemplatesPaneProps = {
  controller: AssistantTemplatesController;
  assistants: Assistant[];
  localeKey: string;
  onOpenInstance: (assistantId: string) => void;
  onStartInstanceChat: (assistantId: string) => void;
  onToggleInstance: (assistantId: string, enabled: boolean) => void;
  onCreated: (assistantId: string) => void;
};

const TemplatesPane: React.FC<TemplatesPaneProps> = ({
  controller,
  assistants,
  localeKey,
  onOpenInstance,
  onStartInstanceChat,
  onToggleInstance,
  onCreated,
}) => {
  const { t } = useTranslation();
  const [selectedTemplate, setSelectedTemplate] = useState<AssistantTemplate | null>(null);

  const existingNames = useMemo(() => assistants.map((assistant) => assistant.name), [assistants]);

  const handleCreated = useCallback(
    (assistantId: string) => {
      setSelectedTemplate(null);
      onCreated(assistantId);
    },
    [onCreated]
  );

  if (controller.loading) {
    return (
      <div className='flex justify-center py-40px'>
        <Spin />
      </div>
    );
  }

  if (controller.error && controller.templates.length === 0) {
    return (
      <Alert
        type='error'
        content={controller.error}
        action={
          <Button size='small' onClick={() => void controller.refresh()}>
            {t('common.retry', { defaultValue: 'Retry' })}
          </Button>
        }
      />
    );
  }

  return (
    <div data-testid='assistant-templates-pane' className='flex flex-col gap-12px'>
      {controller.kaneoError ? (
        <Alert
          type='warning'
          content={t('settings.assistantTemplateKaneoUnavailable', {
            defaultValue: 'Kaneo templates are unavailable right now: {{error}}',
            error: controller.kaneoError,
          })}
        />
      ) : null}

      <div className='flex items-center justify-between gap-8px'>
        <Typography.Text className='text-12px text-t-tertiary'>
          {t('settings.assistantTemplateLead', {
            defaultValue:
              'Templates define a role. Create as many assistants from one template as you need; each gets its own workspace.',
          })}
        </Typography.Text>
        <Button size='small' type='text' onClick={() => void controller.refresh()}>
          {t('common.refresh', { defaultValue: 'Refresh' })}
        </Button>
      </div>

      {controller.templates.length === 0 ? (
        <Empty description={t('settings.assistantTemplateEmpty', { defaultValue: 'No templates available yet.' })} />
      ) : (
        <div className='grid grid-cols-1 gap-10px md:grid-cols-2'>
          {controller.templates.map((template) => (
            <AssistantTemplateCard
              key={template.id}
              template={template}
              instances={controller.instancesByTemplate.get(template.id) ?? []}
              localeKey={localeKey}
              onCreate={setSelectedTemplate}
              onOpenInstance={onOpenInstance}
              onStartInstanceChat={onStartInstanceChat}
              onToggleInstance={onToggleInstance}
            />
          ))}
        </div>
      )}

      <TemplateCreateModal
        template={selectedTemplate}
        controller={controller}
        localeKey={localeKey}
        existingNames={existingNames}
        onCancel={() => setSelectedTemplate(null)}
        onCreated={handleCreated}
      />
    </div>
  );
};

export default TemplatesPane;
