import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ConfigManager } from '../../../core/config/ConfigManager';
import { useI18n } from '../../../i18n/useI18n';
import { PROMPT_CONTEXT_PRESETS, type PromptContextPreset } from '../../../constants/promptPresets';

const TemplatesSettings: React.FC = () => {
  const { t } = useI18n();
  const [customInstructions, setCustomInstructions] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const configManager = ConfigManager.instance();

  useEffect(() => {
    const loadConfig = async () => {
      if (!configManager.getIsInitialized()) {
        await configManager.initialize();
      }

      setCustomInstructions((configManager.get('templates.custom_instructions') as string) || '');
    };

    void loadConfig();
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [configManager]);

  const persistNow = useCallback(async (value: string, feedback?: string) => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    try {
      await configManager.set('templates.custom_instructions', value);
      if (feedback) setStatusMessage(feedback);
    } catch (error) {
      console.error('Failed to save custom instructions:', error);
    }
  }, [configManager]);

  const handleCustomInstructionsChange = (value: string) => {
    setCustomInstructions(value);
    setStatusMessage(null);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void persistNow(value);
    }, 600);
  };

  const applyPreset = (preset: PromptContextPreset, mode: 'replace' | 'append') => {
    const trimmedCurrent = customInstructions.trim();
    const nextValue = mode === 'append' && trimmedCurrent.length > 0
      ? `${trimmedCurrent}\n\n${preset.content}`
      : preset.content;
    setCustomInstructions(nextValue);
    void persistNow(nextValue, t('settings.templates.presetApplied', { name: t(preset.labelKey) }));
  };

  const clearInstructions = () => {
    setCustomInstructions('');
    void persistNow('', t('settings.templates.cleared'));
  };

  return (
    <div className="settings-section">
      <div className="settings-section-header">
        <h3>{t('settings.templates.title')}</h3>
      </div>

      <div className="settings-section-content">
        <div className="settings-group">
          <h4>{t('settings.templates.presetsTitle')}</h4>
          <p className="settings-help">{t('settings.templates.presetsHelp')}</p>
          <div className="templates-list">
            {PROMPT_CONTEXT_PRESETS.map(preset => (
              <div key={preset.id} className="template-item">
                <div className="template-info">
                  <div className="template-name">{t(preset.labelKey)}</div>
                  <div className="template-description">{t(preset.descriptionKey)}</div>
                </div>
                <div className="template-actions">
                  <button
                    type="button"
                    className="settings-preset-btn primary"
                    onClick={() => applyPreset(preset, 'replace')}
                  >
                    {t('settings.templates.loadPreset')}
                  </button>
                  <button
                    type="button"
                    className="settings-preset-btn"
                    onClick={() => applyPreset(preset, 'append')}
                  >
                    {t('settings.templates.appendPreset')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="settings-group">
          <div className="settings-group-header-row">
            <h4>{t('settings.templates.customInstructions')}</h4>
            {customInstructions.trim().length > 0 && (
              <button
                type="button"
                className="settings-preset-btn subtle"
                onClick={clearInstructions}
              >
                {t('settings.templates.clear')}
              </button>
            )}
          </div>

          <div className="settings-item">
            <textarea
              className="settings-textarea"
              placeholder={t('settings.templates.placeholder')}
              rows={12}
              value={customInstructions}
              onChange={(e) => handleCustomInstructionsChange(e.target.value)}
            />
          </div>
          {statusMessage && <div className="settings-template-status">{statusMessage}</div>}
        </div>
      </div>
    </div>
  );
};

export default TemplatesSettings;
