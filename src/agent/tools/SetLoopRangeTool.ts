import { BaseTool } from './BaseTool';
import type { ToolParameter, ToolResult } from './BaseTool';
import { ChangeLoopSettingsCommand } from '../../core/commands';

export class SetLoopRangeTool extends BaseTool {
  readonly name = 'set_loop_range';
  readonly description =
    'Enable or disable playback/export looping and optionally set the loop bar range using 1-based inclusive bar numbers (start_bar and end_bar). Useful for configuring seamless game BGM loops.';

  readonly parameters: Record<string, ToolParameter> = {
    enabled: {
      type: 'boolean',
      description: 'Whether looping should be enabled (true) or disabled (false).',
      required: true,
    },
    start_bar: {
      type: 'number',
      description: '1-based inclusive start bar number (e.g., 1 for the first bar). Optional when disabling loop.',
      required: false,
    },
    end_bar: {
      type: 'number',
      description: '1-based inclusive end bar number (e.g., 32 for a 32-bar loop). Optional when disabling loop.',
      required: false,
    },
  };

  async execute(params: Record<string, unknown>): Promise<ToolResult> {
    try {
      const enabled = params.enabled;
      if (typeof enabled !== 'boolean') {
        return this.createErrorResult('Parameter "enabled" must be a boolean.');
      }

      const project = this.getCurrentProject();
      const maxBars = project.getMaxBars();
      let nextRange: [number, number] = project.getLoopingRange();

      if (params.start_bar !== undefined || params.end_bar !== undefined) {
        const startBar1 = Number(params.start_bar ?? 1);
        const endBar1 = Number(params.end_bar ?? maxBars);
        if (!Number.isInteger(startBar1) || !Number.isInteger(endBar1)) {
          return this.createErrorResult('start_bar and end_bar must be integers.');
        }
        if (startBar1 < 1 || endBar1 < startBar1 || endBar1 > maxBars) {
          return this.createErrorResult(`Bar range must satisfy 1 <= start_bar <= end_bar <= ${maxBars}.`);
        }
        nextRange = [startBar1 - 1, endBar1 - 1];
      } else if (enabled && nextRange[0] === 0 && nextRange[1] === 0) {
        nextRange = [0, Math.max(0, maxBars - 1)];
      }

      const command = new ChangeLoopSettingsCommand({
        isLooping: enabled,
        loopingRange: nextRange,
      });
      this.executeCommand(command);

      return this.createSuccessResult(
        enabled
          ? `Loop enabled for bars ${nextRange[0] + 1}-${nextRange[1] + 1}.`
          : 'Loop disabled.',
      );
    } catch (error) {
      return this.createErrorResult(`Failed to set loop range: ${error}`);
    }
  }
}
