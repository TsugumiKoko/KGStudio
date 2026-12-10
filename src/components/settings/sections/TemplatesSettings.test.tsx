import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TemplatesSettings from './TemplatesSettings';
import { ConfigManager } from '../../../core/config/ConfigManager';
import { RTS_PROJECT_BGM_CUSTOM_INSTRUCTIONS } from '../../../constants/promptPresets';

describe('TemplatesSettings', () => {
  const store = new Map<string, unknown>();

  beforeEach(() => {
    vi.restoreAllMocks();
    store.clear();
    const cm = ConfigManager.instance();
    vi.spyOn(cm, 'getIsInitialized').mockReturnValue(true);
    vi.spyOn(cm, 'get').mockImplementation((key: string) => store.get(key));
    vi.spyOn(cm, 'set').mockImplementation(async (key: string, value: unknown) => {
      store.set(key, value);
    });
  });

  it('loads, appends, and clears the RTS_Project BGM custom instruction preset', async () => {
    store.set('templates.custom_instructions', 'Existing note');
    render(<TemplatesSettings />);

    const textarea = await screen.findByRole('textbox');
    expect(textarea).toHaveValue('Existing note');

    // Append preset preserves existing custom instructions
    fireEvent.click(screen.getByRole('button', { name: 'Append' }));
    await waitFor(() => expect(store.get('templates.custom_instructions')).toBe(`Existing note\n\n${RTS_PROJECT_BGM_CUSTOM_INSTRUCTIONS}`));
    expect(textarea).toHaveValue(`Existing note\n\n${RTS_PROJECT_BGM_CUSTOM_INSTRUCTIONS}`);

    // Load replaces with clean preset
    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    await waitFor(() => expect(store.get('templates.custom_instructions')).toBe(RTS_PROJECT_BGM_CUSTOM_INSTRUCTIONS));
    expect(textarea).toHaveValue(RTS_PROJECT_BGM_CUSTOM_INSTRUCTIONS);

    // Clear resets instructions
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(store.get('templates.custom_instructions')).toBe(''));
    expect(textarea).toHaveValue('');
  });
});
