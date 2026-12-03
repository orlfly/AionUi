import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

import SiderFooter from '@/renderer/components/layout/Sider/SiderFooter';
import { getSiderTooltipProps } from '@renderer/utils/ui/siderTooltip';

describe('SiderFooter logout', () => {
  afterEach(() => cleanup());

  it('renders a logout control and invokes its handler', () => {
    const onLogout = vi.fn();
    render(
      <SiderFooter
        isMobile={false}
        isSettings={false}
        theme='light'
        siderTooltipProps={getSiderTooltipProps(false)}
        onSettingsClick={() => {}}
        onThemeToggle={() => {}}
        onLogout={onLogout}
      />
    );

    fireEvent.click(screen.getByTestId('logout-button'));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
