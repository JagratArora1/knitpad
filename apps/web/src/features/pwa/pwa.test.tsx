import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OnlineStatus } from './online-status.tsx';
import { UpdatePrompt } from './update-prompt.tsx';

function setOnline(online: boolean): void {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('OnlineStatus', () => {
  it('follows the browser going offline and back online', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    render(<OnlineStatus sync={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Online');

    act(() => setOnline(false));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Offline: changes are saved on this device',
    );

    act(() => setOnline(true));
    expect(screen.getByRole('status')).toHaveTextContent('Online');
  });
});

describe('UpdatePrompt', () => {
  it('renders nothing when there is nothing to say', () => {
    const { container } = render(
      <UpdatePrompt
        needRefresh={false}
        offlineReady={false}
        onUpdate={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('offers to reload for a new version, or to wait', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    const onDismiss = vi.fn();
    render(
      <UpdatePrompt needRefresh offlineReady={false} onUpdate={onUpdate} onDismiss={onDismiss} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('A new version of knitpad is available.');
    await user.click(screen.getByRole('button', { name: 'Reload to update' }));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Later' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('says when the app is ready to work offline', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    render(
      <UpdatePrompt needRefresh={false} offlineReady onUpdate={vi.fn()} onDismiss={onDismiss} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('knitpad is ready to work offline.');
    expect(screen.queryByRole('button', { name: 'Reload to update' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'OK' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
