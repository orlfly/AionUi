/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoAdminUser } from '@/common/types/kaneoProjects';
import { kaneoErrorMessage, kaneoProjectApi } from '@/renderer/services/kaneoProject';
import { Form, Input, Message, Modal, Select, Switch } from '@arco-design/web-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type EditUserModalProps = {
  visible: boolean;
  user: KaneoAdminUser | null;
  isBuiltInAdmin: boolean;
  onCancel: () => void;
  onSaved: () => void;
};

type EditUserFormValues = {
  name: string;
  role: 'admin' | 'user';
};

const EditUserModal: React.FC<EditUserModalProps> = ({ visible, user, isBuiltInAdmin, onCancel, onSaved }) => {
  const { t } = useTranslation();
  const [form] = Form.useForm<EditUserFormValues>();
  const [active, setActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible || !user) return;
    form.setFieldsValue({ name: user.name, role: user.role });
    setActive(!user.banned);
  }, [form, user, visible]);

  const close = () => {
    form.resetFields();
    onCancel();
  };

  const handleSubmit = async (): Promise<void> => {
    if (!user) return;
    const values = await form.validate();
    setSubmitting(true);
    try {
      await kaneoProjectApi.updateAdminUser.invoke({
        userId: user.id,
        name: values.name.trim(),
        role: values.role,
        banned: !active,
      });
      Message.success(t('settings.usersUpdated', { defaultValue: 'User updated' }));
      form.resetFields();
      onSaved();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      title={t('settings.usersEditTitle', { defaultValue: 'Edit user' })}
      okText={t('settings.usersSave', { defaultValue: 'Save' })}
      cancelText={t('settings.usersCancel', { defaultValue: 'Cancel' })}
      confirmLoading={submitting}
      onCancel={close}
      onOk={async (): Promise<void> => {
        try {
          await handleSubmit();
        } catch (error) {
          if (error instanceof Error) Message.error(kaneoErrorMessage(error));
        }
      }}
      unmountOnExit
    >
      <Form form={form} layout='vertical'>
        <Form.Item
          label={t('settings.usersDisplayName', { defaultValue: 'Display name' })}
          field='name'
          rules={[
            { required: true, message: t('settings.usersNameRequired', { defaultValue: 'Enter a display name' }) },
          ]}
        >
          <Input autoComplete='off' />
        </Form.Item>
        <Form.Item label={t('settings.usersRole', { defaultValue: 'Role' })} field='role'>
          <Select
            disabled={isBuiltInAdmin}
            options={[
              { label: t('settings.usersRoleUser', { defaultValue: 'User' }), value: 'user' },
              { label: t('settings.usersRoleAdmin', { defaultValue: 'Administrator' }), value: 'admin' },
            ]}
          />
        </Form.Item>
        <Form.Item
          label={t('settings.usersStatus', { defaultValue: 'Status' })}
          extra={
            isBuiltInAdmin
              ? t('settings.usersBuiltInAdminHint', {
                  defaultValue: 'The built-in administrator cannot be demoted or disabled.',
                })
              : t('settings.usersRoleChangeHint', {
                  defaultValue: 'Role and status changes take effect at the next sign-in.',
                })
          }
        >
          <Switch
            checked={active}
            disabled={isBuiltInAdmin}
            checkedText={t('settings.usersStatusActive', { defaultValue: 'Active' })}
            uncheckedText={t('settings.usersStatusDisabled', { defaultValue: 'Disabled' })}
            onChange={setActive}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default EditUserModal;
