/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { Form, Input, Modal, Select } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type { KaneoBoard, KaneoMember } from '@/common/types/kaneoProjects';
import { PRIORITIES, priorityTranslationKey } from '../utils/tasks';

export type NewTaskValues = {
  title: string;
  description?: string;
  status: string;
  priority: string;
  dueDate?: string;
  userId?: string;
};

type NewTaskDialogProps = {
  visible: boolean;
  board: KaneoBoard;
  members: KaneoMember[];
  initialStatus?: string;
  initialDueDate?: string;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: NewTaskValues) => void | Promise<void>;
};

const NewTaskDialog: React.FC<NewTaskDialogProps> = ({
  visible,
  board,
  members,
  initialStatus,
  initialDueDate,
  submitting,
  onCancel,
  onSubmit,
}) => {
  const { t } = useTranslation();
  const [form] = Form.useForm<NewTaskValues>();

  useEffect(() => {
    if (!visible) return;
    form.resetFields();
    form.setFieldsValue({
      status: initialStatus ?? board.columns[0]?.slug,
      priority: 'no-priority',
      dueDate: initialDueDate,
    });
  }, [visible, initialStatus, initialDueDate, board.columns, form]);

  return (
    <Modal
      title={t('projects.task.new')}
      visible={visible}
      onCancel={onCancel}
      confirmLoading={submitting}
      okText={t('projects.task.create')}
      cancelText={t('projects.form.cancel')}
      autoFocus={false}
      focusLock
      onOk={() => {
        void form
          .validate()
          .then((values) => onSubmit(values))
          .catch(() => {});
      }}
    >
      <Form form={form} layout='vertical'>
        <Form.Item
          label={t('projects.task.title')}
          field='title'
          rules={[{ required: true }, { minLength: 8, message: t('projects.task.titleMin') }]}
        >
          <Input placeholder={t('projects.task.titlePlaceholder')} maxLength={200} />
        </Form.Item>
        <Form.Item label={t('projects.task.description')} field='description'>
          <Input.TextArea
            placeholder={t('projects.task.descriptionPlaceholder')}
            autoSize={{ minRows: 3, maxRows: 8 }}
          />
        </Form.Item>
        <div className='grid grid-cols-2 gap-12px'>
          <Form.Item label={t('projects.task.status')} field='status' rules={[{ required: true }]}>
            <Select>
              {board.columns.map((column) => (
                <Select.Option key={column.slug} value={column.slug}>
                  {column.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item label={t('projects.task.priority')} field='priority'>
            <Select>
              {PRIORITIES.map((priority) => (
                <Select.Option key={priority} value={priority}>
                  {t(priorityTranslationKey(priority))}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item label={t('projects.task.dueDate')} field='dueDate'>
            <Input type='date' />
          </Form.Item>
          <Form.Item label={t('projects.task.assignee')} field='userId'>
            <Select allowClear>
              {members.map((member) => (
                <Select.Option key={member.id} value={member.id}>
                  {member.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
        </div>
      </Form>
    </Modal>
  );
};

export default NewTaskDialog;
