import { BaseTool } from './BaseTool';
import type { ToolParameter, ToolResult } from './BaseTool';
import { UpdateTrackCommand } from '../../core/commands';
import { normalizeStemGroup } from '../../constants/stemConstants';
import { KGAudioInterface } from '../../core/audio-interface/KGAudioInterface';

export class UpdateTrackStemGroupTool extends BaseTool {
  readonly name = 'update_track_stem_group';
  readonly description =
    'Assign or clear the adaptive BGM stem_group on a track (e.g., "macro", "skirmish", "titan", "boss", "stinger", or empty string to clear). Used for vertical layering preview and stem package export.';

  readonly parameters: Record<string, ToolParameter> = {
    track_id: {
      type: 'number',
      description: 'Numeric track ID (preferred).',
      required: false,
    },
    track_name: {
      type: 'string',
      description: 'Exact track name if track_id is omitted.',
      required: false,
    },
    stem_group: {
      type: 'string',
      description: 'Stem group slug (e.g., "macro", "skirmish", "titan", "boss", "stinger") or "" to clear.',
      required: true,
    },
  };

  async execute(params: Record<string, unknown>): Promise<ToolResult> {
    try {
      const tracks = this.getCurrentProject().getTracks();
      let targetTrack = undefined;

      if (params.track_id !== undefined && params.track_id !== null && String(params.track_id).trim() !== '') {
        const numericId = Number(params.track_id);
        if (!Number.isFinite(numericId)) {
          return this.createErrorResult('Invalid track_id.');
        }
        targetTrack = tracks.find(t => t.getId() === numericId);
      } else if (typeof params.track_name === 'string' && params.track_name.trim() !== '') {
        targetTrack = tracks.find(t => t.getName() === params.track_name);
      } else {
        return this.createErrorResult('Provide either track_id or track_name.');
      }

      if (!targetTrack) {
        return this.createErrorResult('Target track not found.');
      }

      if (typeof params.stem_group !== 'string') {
        return this.createErrorResult('Parameter "stem_group" must be a string.');
      }

      const normalized = normalizeStemGroup(params.stem_group) ?? null;
      const command = new UpdateTrackCommand(targetTrack.getId(), { stemGroup: normalized });
      this.executeCommand(command);
      KGAudioInterface.instance().syncAdaptivePreviewGains(0);

      return this.createSuccessResult(
        normalized
          ? `Assigned stem_group "${normalized}" to track ${targetTrack.getId()} ("${targetTrack.getName()}").`
          : `Cleared stem_group on track ${targetTrack.getId()} ("${targetTrack.getName()}").`,
      );
    } catch (error) {
      return this.createErrorResult(`Failed to update track stem group: ${error}`);
    }
  }
}
