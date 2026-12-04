import { ConfigManager } from '../core/config/ConfigManager';

export const MCP_DISABLED_MESSAGE = 'MCP requests are disabled in KGStudio. Ask the user to enable "Allow MCP requests" in KGStudio → Settings → MCP before retrying.';

export function isMcpEnabled(): boolean {
  return ConfigManager.instance().get('general.mcp_enabled') === true;
}
