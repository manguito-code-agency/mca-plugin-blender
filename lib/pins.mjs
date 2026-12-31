export const EXCLUDE_NEWER = "2026-12-16T00:00:00Z";
export const COMMUNITY_VERSION = "2.6.5";
export const COMMUNITY_ADDON = [2, 7];
export const OFFICIAL_COMMIT = "2cea8d566dde07fbac28a61d698909d69724e853";

export const ADDON_SOURCE = {
  from: `mcp-for-blender ${COMMUNITY_VERSION} from files.pythonhosted.org`,
  url: "https://files.pythonhosted.org/packages/bf/3e/8344a0f291c5d11af3542caf43de3757b495e7c3095a78ca42e8ef1418e1/mcp_for_blender-2.6.5-py3-none-any.whl",
  sha256: "6dae6727cc8668710daf6bf5fc250897def0c6a38ee08b776ee6beff908ddfa5",
  entry: "blender_mcp/bundled/addon.py",
  fileSha256:
    "346775bad51d9971c4570becc18a47dfb268747952d0447a333aafcf73d407fd",
  file: "blender_mcp.py",
  addon: COMMUNITY_ADDON,
  protocol: 21,
};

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

export const INSTALL_ADDON = `uvx ${SERVERS.community.args.join(" ")} install-addon`;
