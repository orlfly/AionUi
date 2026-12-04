/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AssistantTemplate } from '@/common/types/agent/assistantTypes';
import { ipcBridge } from '@/common';
import { parseError } from '@/common/utils';
import { Button, Form, Input, Message, Modal, Select } from '@arco-design/web-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssistantTemplatesController } from '../useAssistantTemplates';
import { uniqueAssistantName } from '../useAssistantTemplates';

type TemplateCreateModalProps = {
  template: AssistantTemplate | null;
  controller: AssistantTemplatesController;
  localeKey: string;
  existingNames: string[];
  onCancel: () => void;
  onCreated: (assistantId: string) => void;
};

const TemplateCreateModal: React.FC<TemplateCreateModalProps> = ({
  template,
  controller,
  localeKey,
  existingNames,
  onCancel,
  onCreated,
}) => {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [agentId, setAgentId] = useState<string | undefined>();
  const [engines, setEngines] = useState<Array<{ id: string; name: string }>>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!template) return;
    const used = existingNames.map((value) => ({ name: value }));
    setName(uniqueAssistantName(template.name, used));
    setAgentId(template.agent_id);
    void ipcBridge.acpConversation.getManagedAgents
      .invoke()
      .then((agents) => {
        const list = agents.filter((agent) => Boolean(agent.id)).map((agent) => ({ id: agent.id, name: agent.name }));
        setEngines(list);
        setAgentId((previous) => previous ?? list[0]?.id);
      })
      .catch(() => setEngines([]));
  }, [existingNames, template]);

  const canSubmit = useMemo(
    () => Boolean(template && name.trim() && agentId && !creating),
    [agentId, creating, name, template]
  );

  const submit = async () => {
    if (!template || !canSubmit) return;
    if (existingNames.some((value) => value.trim().toLowerCase() === name.trim().toLowerCase())) {
      Message.error(
        t('settings.assistantTemplateNameTaken', { defaultValue: 'That assistant name is already in use.' })
      );
      return;
    }
    setCreating(true);
    try {
      const created = await controller.createFromTemplate(template, {
        name: name.trim(),
        agentId,
        locale: localeKey,
      });
      Message.success(t('common.createSuccess', { defaultValue: 'Created successfully' }));
      onCreated(created.id);
    } catch (error) {
      Message.error(parseError(error));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      visible={Boolean(template)}
      title={t('settings.assistantTemplateCreateTitle', { defaultValue: 'Create assistant from template' })}
      onCancel={onCancel}
      onOk={() => void submit()}
      okButtonProps={{ loading: creating, disabled: !canSubmit }}
      okText={t('common.create', { defaultValue: 'Create' })}
      cancelText={t('common.cancel', { defaultValue: 'Cancel' })}
      style={{ maxWidth: '92vw', width: 460 }}
    >
      {template ? (
        <Form layout='vertical' className='pt-8px'>
          <Form.Item label={t('settings.assistantTemplateFieldName', { defaultValue: 'Assistant name' })} required>
            <Input value={name} onChange={setName} placeholder={template.name} autoFocus />
          </Form.Item>
          <Form.Item label={t('settings.assistantTemplateFieldEngine', { defaultValue: 'Runtime engine' })} required>
            <Select
              value={agentId}
              onChange={setAgentId}
              options={engines.map((engine) => ({ label: engine.name, value: engine.id }))}
              placeholder={t('settings.assistantTemplateEnginePlaceholder', { defaultValue: 'Choose an engine' })}
            />
          </Form.Item>
          <div className='rounded-8px bg-fill-1 p-10px text-12px leading-18px text-t-secondary'>
            {t('settings.assistantTemplateWorkspaceNote', {
              defaultValue:
                'This assistant gets its own private workspace. Create as many assistants from this template as you need; they never share files.',
            })}
          </div>
          <div className='mt-10px flex flex-wrap gap-6px text-11px text-t-tertiary'>
            <span>
              {t('settings.assistantTemplateSkills', {
                defaultValue: '{{count}} skills',
                count: template.skills?.length ?? 0,
              })}
            </span>
            {template.role ? <span>· {template.role}</span> : null}
          </div>
          <div className='mt-8px flex justify-end'>
            <Button
              size='mini'
              type='text'
              onClick={() =>
                setName(
                  uniqueAssistantName(
                    template.name,
                    existingNames.map((value) => ({ name: value }))
                  )
                )
              }
            >
              {t('settings.assistantTemplateResetName', { defaultValue: 'Use default name' })}
            </Button>
          </div>
        </Form>
      ) : null}
    </Modal>
  );
};

export default TemplateCreateModal;
