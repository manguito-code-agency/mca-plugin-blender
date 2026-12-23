export const EXCLUDE_NEWER = "2026-12-16T00:00:00Z";
export const COMMUNITY_VERSION = "2.6.5";
export const COMMUNITY_ADDON = [2, 7];
export const OFFICIAL_COMMIT = "2cea8d566dde07fbac28a61d698909d69724e853";

export const SERVERS = {
  community: {
    connector: "blender",
    args: [
      "--exclude-newer",
      EXCLUDE_NEWER,
      `mcp-for-blender@${COMMUNITY_VERSION}`,
    ],
    env: {
      BLENDER_HOST: "localhost",
      BLENDER_MCP_SAFE_MODE: "1",
      BLENDERMCP_NO_UPDATE_CHECK: "1",
      DISABLE_TELEMETRY: "true",
    },
  },
  official: {
    connector: "blender-lab",
    args: [
      "--exclude-newer",
      EXCLUDE_NEWER,
      "--from",
      `git+https://projects.blender.org/lab/blender_mcp@${OFFICIAL_COMMIT}#subdirectory=mcp`,
      "blender-mcp",
    ],
    env: { BLENDER_MCP_HOST: "localhost" },
  },
};
