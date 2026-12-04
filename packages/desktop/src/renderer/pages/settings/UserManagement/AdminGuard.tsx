/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import AppLoader from '@/renderer/components/layout/AppLoader';
import { useAuth } from '@/renderer/hooks/context/AuthContext';
import SettingsPageWrapper from '@/renderer/pages/settings/components/SettingsPageWrapper';
import { Result } from '@arco-design/web-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

const AdminGuard: React.FC<React.PropsWithChildren> = ({ children }) => {
  const { t } = useTranslation();
  const { status, user } = useAuth();

  if (status === 'checking') return <AppLoader />;
  if (!user?.isAdmin) {
    return (
      <SettingsPageWrapper>
        <Result
          status='403'
          title={t('settings.usersForbiddenTitle', { defaultValue: 'Administrator access required' })}
          subTitle={t('settings.usersForbiddenDescription', {
            defaultValue: 'Only a Kaneo instance administrator can manage user accounts.',
          })}
        />
      </SettingsPageWrapper>
    );
  }
  return <>{children}</>;
};

export default AdminGuard;
