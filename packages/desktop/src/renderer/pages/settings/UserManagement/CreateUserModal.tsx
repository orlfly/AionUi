/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { kaneoErrorMessage, kaneoProjectApi } from '@/renderer/services/kaneoProject';
import type { KaneoAdminCreateUserInput } from '@/common/types/kaneoProjects';
import { Form, Input, Message, Modal, Select } from '@arco-design/web-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type CreateUserModalProps = {
  visible: boolean;
  onCancel: () => void;
  onCreated: () => void;
};

type CreateUserFormValues = {
  username: string;
  name: string;
  email?: string;
  password: string;
  confirmPassword: string;
  role: 'admin' | 'user';
};

const CreateUserModal: React.FC<CreateUserModalProps> = ({ visible, onCancel, onCreated }) => {
  const { t } = useTranslation();
  const [form] = Form.useForm<CreateUserFormValues>();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) form.resetFields();
  }, [form, visible]);

  const close = () => {
    form.resetFields();
    onCancel();
  };

  const handleSubmit = async (): Promise<void> => {
    const values = await form.validate();
    setSubmitting(true);
    try {
      const input: KaneoAdminCreateUserInput = {
        username: values.username.trim(),
        name: values.name.trim(),
        email: values.email?.trim() || undefined,
        password: values.password,
        role: values.role,
      };
      await kaneoProjectApi.createAdminUser.invoke(input);
      Message.success(t('settings.usersCreated', { defaultValue: 'User created' }));
      form.resetFields();
      onCreated();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      title={t('settings.usersCreateTitle', { defaultValue: 'Create user' })}
      okText={t('settings.usersCreate', { defaultValue: 'Create user' })}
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
      <Form form={form} layout='vertical' initialValues={{ role: 'user' }}>
        <Form.Item
          label={t('settings.usersUsername', { defaultValue: 'Username' })}
          field='username'
          rules={[
            { required: true, message: t('settings.usersUsernameRequired', { defaultValue: 'Enter a username' }) },
          ]}
          extra={t('settings.usersUsernameHint', {
            defaultValue: 'Lowercase letters, numbers, and underscores.',
          })}
        >
          <Input autoComplete='off' placeholder='alice' />
        </Form.Item>
        <Form.Item
          label={t('settings.usersDisplayName', { defaultValue: 'Display name' })}
          field='name'
          rules={[
            { required: true, message: t('settings.usersNameRequired', { defaultValue: 'Enter a display name' }) },
          ]}
        >
          <Input autoComplete='off' />
        </Form.Item>
        <Form.Item
          label={t('settings.usersEmail', { defaultValue: 'Email' })}
          field='email'
          rules={[
            {
              type: 'email',
              message: t('settings.usersEmailInvalid', { defaultValue: 'Enter a valid email address' }),
            },
          ]}
        >
          <Input autoComplete='off' placeholder={t('settings.usersEmailOptional', { defaultValue: 'Optional' })} />
        </Form.Item>
        <Form.Item
          label={t('settings.usersPassword', { defaultValue: 'Password' })}
          field='password'
          rules={[
            { required: true, message: t('settings.usersPasswordRequired', { defaultValue: 'Enter a password' }) },
            {
              minLength: 8,
              message: t('settings.usersPasswordTooShort', {
                defaultValue: 'Password must be at least 8 characters.',
              }),
            },
          ]}
        >
          <Input.Password autoComplete='new-password' />
        </Form.Item>
        <Form.Item
          label={t('settings.usersPasswordConfirm', { defaultValue: 'Confirm password' })}
          field='confirmPassword'
          rules={[
            {
              required: true,
              message: t('settings.usersPasswordConfirmRequired', { defaultValue: 'Confirm the password' }),
            },
            {
              validator: (value, callback) => {
                if (value && value !== form.getFieldValue('password')) {
                  callback(t('settings.usersPasswordMismatch', { defaultValue: 'Passwords do not match' }));
                  return;
                }
                callback();
              },
            },
          ]}
        >
          <Input.Password autoComplete='new-password' />
        </Form.Item>
        <Form.Item label={t('settings.usersRole', { defaultValue: 'Role' })} field='role'>
          <Select
            options={[
              { label: t('settings.usersRoleUser', { defaultValue: 'User' }), value: 'user' },
              { label: t('settings.usersRoleAdmin', { defaultValue: 'Administrator' }), value: 'admin' },
            ]}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default CreateUserModal;
