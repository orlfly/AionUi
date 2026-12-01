/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { Form, Input, Modal, Select } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type { KaneoProject, KaneoTeam } from '@/common/types/kaneoProjects';

export type ProjectFormValues = {
  name: string;
  description?: string;
  icon?: string;
  slug?: string;
  teamId: string;
};

type ProjectDialogProps = {
  visible: boolean;
  project?: KaneoProject | null;
  teams: KaneoTeam[];
  defaultTeamId?: string | null;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: ProjectFormValues) => void | Promise<void>;
};

const EMOJI_CHOICES = ['📋', '🚀', '🧭', '🛠️', '🎨', '🧪', '📦', '🌱', '⚡', '🏗️'];

const ProjectDialog: React.FC<ProjectDialogProps> = ({
  visible,
  project,
  teams,
  defaultTeamId,
  submitting,
  onCancel,
  onSubmit,
}) => {
  const { t } = useTranslation();
  const [form] = Form.useForm<ProjectFormValues>();

  useEffect(() => {
    if (!visible) return;
    if (project) {
      form.setFieldsValue({
        name: project.name,
        description: project.description ?? '',
        icon: project.icon ?? '📋',
        slug: project.slug,
        teamId: project.teamId,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({
        icon: '📋',
        teamId: defaultTeamId ?? teams[0]?.id,
      });
    }
  }, [visible, project, defaultTeamId, teams, form]);

  return (
    <Modal
      title={project ? t('projects.form.editTitle') : t('projects.form.createTitle')}
      visible={visible}
      onCancel={onCancel}
      confirmLoading={submitting}
      onOk={() => {
        void form.validate().then((values) => onSubmit(values));
      }}
      okText={t('projects.form.submit')}
      cancelText={t('projects.form.cancel')}
      autoFocus={false}
      focusLock
    >
      <Form form={form} layout='vertical'>
        <Form.Item label={t('projects.form.name')} field='name' rules={[{ required: true }]}>
          <Input placeholder={t('projects.form.namePlaceholder')} maxLength={80} showWordLimit />
        </Form.Item>
        <Form.Item label={t('projects.form.description')} field='description'>
          <Input.TextArea
            placeholder={t('projects.form.descriptionPlaceholder')}
            autoSize={{ minRows: 3, maxRows: 6 }}
          />
        </Form.Item>
        <div className='grid grid-cols-2 gap-12px'>
          <Form.Item label={t('projects.form.icon')} field='icon'>
            <Select>
              {EMOJI_CHOICES.map((emoji) => (
                <Select.Option key={emoji} value={emoji}>
                  {emoji}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item label={t('projects.form.team')} field='teamId' rules={[{ required: true }]}>
            <Select disabled={Boolean(project)}>
              {teams.map((team) => (
                <Select.Option key={team.id} value={team.id}>
                  {team.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
        </div>
        <Form.Item
          label={t('projects.form.slug')}
          field='slug'
          extra={t('projects.form.slugHint')}
          rules={[{ match: /^[a-z0-9-]*$/, message: t('projects.form.slugInvalid') }]}
        >
          <Input placeholder='my-project' maxLength={40} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default ProjectDialog;
