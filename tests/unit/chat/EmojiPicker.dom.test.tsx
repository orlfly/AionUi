import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConfigProvider } from '@arco-design/web-react';
import EmojiPicker from '@/renderer/components/chat/EmojiPicker';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? _key,
  }),
}));

describe('EmojiPicker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(URL, 'createObjectURL');
  });

  it('renders the builtin avatar tab first with iconized labels and returns the selected builtin avatar route', async () => {
    const onChange = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          blob: () => Promise.resolve(new Blob(['avatar'], { type: 'image/jpeg' })),
        } as unknown as Response)
      )
    );
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:dashboard-creator'),
      configurable: true,
    });

    render(
      <ConfigProvider>
        <EmojiPicker
          builtinAvatars={[
            {
              id: 'dashboard-creator',
              label: 'Dashboard Creator',
              src: '/api/assistants/dashboard-creator/avatar',
            },
          ]}
          onChange={onChange}
        >
          <button type='button'>Open picker</button>
        </EmojiPicker>
      </ConfigProvider>
    );

    fireEvent.click(screen.getByText('Open picker'));
    const tabs = screen.getAllByRole('tab');
    const tabTitles = tabs.map((tab) => tab.textContent);
    expect(tabTitles).toEqual(['👤 Built-in', '🙂 Emoji']);

    fireEvent.click(tabs[0]!);
    fireEvent.click(await screen.findByAltText('Dashboard Creator'));

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith('/api/assistants/dashboard-creator/avatar');
    });
  });
});
