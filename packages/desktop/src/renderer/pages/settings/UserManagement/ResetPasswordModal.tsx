/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { KaneoAdminUser } from '@/common/types/kaneoProjects';
import { kaneoErrorMessage, kaneoProjectApi } from '@/renderer/services/kaneoProject';
import { Form, Input, Message, Modal } from '@arco-design/web-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type ResetPasswordModalProps = {
  visible: boolean;
  user: KaneoAdminUser | null;
  onCancel: () => void;
  onReset: () => void;
};

type ResetPasswordFormValues = {
  password: string;
  confirmPassword: string;
};

const ResetPasswordModal: React.FC<ResetPasswordModalProps> = ({ visible, user, onCancel, onReset }) => {
  const { t } = useTranslation();
  const [form] = Form.useForm<ResetPasswordFormValues>();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) form.resetFields();
  }, [form, visible]);

  const close = () => {
    form.resetFields();
    onCancel();
  };

  const handleSubmit = async (): Promise<void> => {
    if (!user) return;
    const values = await form.validate();
    setSubmitting(true);
    try {
      await kaneoProjectApi.resetAdminUserPassword.invoke({ userId: user.id, password: values.password });
      Message.success(t('settings.usersPasswordReset', { defaultValue: 'Password reset' }));
      form.resetFields();
      onReset();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      title={t('settings.usersResetTitle', {
        defaultValue: 'Reset password for {{username}}',
        username: user?.username ?? user?.name ?? '',
      })}
      okText={t('settings.usersResetPassword', { defaultValue: 'Reset password' })}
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
      <p className='m-0 mb-16px text-13px text-t-secondary'>
        {t('settings.usersResetPasswordHelp', {
          defaultValue: 'Set a new password. The user can sign in with it immediately.',
        })}
      </p>
      <Form form={form} layout='vertical'>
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
      </Form>
    </Modal>
  );
};

export default ResetPasswordModal;
