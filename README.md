<picture>
  <source media="(max-width: 767px)" srcset="docs/banner-phone.webp">
  <img src="docs/banner.webp" width="100%" alt="mca-plugin-blender. 3D models for web apps, games and 3D printing, made with Blender.">
</picture>

# mca-plugin-blender

A plugin for [manguito-code-agency](https://github.com/manguito-code-agency/manguito-code-agency). It connects Blender and adds one role, `blender-artist`, that takes a 3D asset from an idea to a measured file for a web page or game, and also prepares parts for 3D printing.

Read [SECURITY.md](SECURITY.md) first: the connection runs code inside Blender with your rights.

## What it does

- A role and four skills: `blender-session` (safety rules), `blender-references`, `blender-web-asset`, `blender-print`.
- Eight skills with helper scripts copied unchanged from [EL4CTEO/blender-skills](https://github.com/EL4CTEO/blender-skills) (MIT): core, asset QA, export pipelines, game optimization, retopology and UV, texture baking, PBR materials, animation.
- One of two Blender connections, chosen at install, at a pinned version.
- `glb-report`: triangles, draw calls, materials, textures, size, names and clips of a GLB, against a phone or desktop budget, and the `<name>.asset.json` handover.
- `view.mjs`: one local page that shows the model with three.js.
- Print check and STL export in a background Blender.

| Connection                                                                                                       | Made by                | Checks scripts              | Free model search |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------- | --------------------------- | ----------------- |
| `community` ([mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) 2.6.5, safe mode on, usage data off) | a community project    | yes, a check, not a sandbox | yes               |
| `official` ([Blender Lab](https://projects.blender.org/lab/blender_mcp) 1.0.3)                                   | the Blender Foundation | no                          | no                |

## Install

```
mca plugin add blender
```

`mca` is the kit's installer and is not on your PATH. Run it as `node <engine>/current/bin/mca.mjs`, the line `mca init` prints; by default `<engine>` is `~/Documents/Projects/.manguito-code-agency`.

The install asks which connection you want; enter takes `community`. From kit 0.3.8, `setup` then starts by itself in your own terminal. With `community` it offers to put the add-on into Blender, and you tick it there.

## Requirements

- Kit 0.3.8 or newer, Node 22 or newer.
- Blender 5.2 or 5.3. The scripts here were run with 5.3.1.
- [uv](https://docs.astral.sh/uv/) (`uvx`), and `git` for the official connection.
- In the open Blender, the add-on of the chosen connection. Start Blender once first: a Blender that was never started has no folder for add-ons yet.
  - community: say yes when `setup` offers it, or run `uvx --exclude-newer 2026-12-16T00:00:00Z mcp-for-blender@2.6.5 install-addon`. Then tick "MCP for Blender" in Edit > Preferences > Add-ons.
  - official: add the extensions repository `https://lab.blender.org/`, install "MCP", turn on "Allow online access". The connection does not work without it, and it also lets Blender itself go online, for example to its extensions site and online assets.
- Enable only one of the two add-ons: both use port 9876, and the plugin has no setting for another port. With the wrong one enabled: the community connection takes about 40 seconds and answers "Incomplete JSON"; the official one does not answer at all until its long time limit.

## Blocked tools

The plugin asks the kit to deny `render_cloud`, the four `generate_*` tools, `record_trajectory_feedback` and `get_addon_status` (community), and the `_for_cli` tools (official, they do not work). On Claude Code these are deny rules, your main session included. On Antigravity the kit writes them as `disabledTools` of the server, which Antigravity documents as tools withheld from the agent; this has not been tried on a real Antigravity, and its documentation does not say whether a call by name is also refused. The kit has no switch to lift one entry and writes a removed entry back. To use one of them, do that step yourself in Blender, or remove the plugin.

## Setup

```
node .agents/core/bin/mca.mjs plugin blender setup
node .agents/core/bin/mca.mjs plugin blender test
```

The kit withholds environment variables that look like secrets from both commands.

`setup` looks and prints: Blender, `uvx`, the add-on, other Blender connectors and slicer. `--blender <path>` is remembered, and only after that program answers as Blender.

In your own terminal, with the `community` connection, it then offers to put the add-on into Blender. It names the file and where it goes, and does nothing until you say yes. Enter is yes for a new file and no when it would replace one. Anything typed before the question shows is ignored. The add-on is the one inside `mcp-for-blender` 2.6.5 from PyPI, checked against a pinned checksum, and it goes to `scripts/addons/blender_mcp.py` of the Blender version that `setup` found. Only that file is ever replaced, when it holds an older version that can be read, and it is kept beside the new one, ending in `.bak`. Another copy of the add-on, a newer or changed one, one with no readable version, and a link are left alone. An add-on that is already ticked in Blender runs at the next start of Blender. Without a terminal, and in an agent's session, nothing is asked, downloaded or written to Blender.

`test` runs a small export and print check in a background Blender on files it makes itself.

First asset: ask for "a low-poly lamp for a web page". The role writes down a budget, gathers references, models in Blender, exports, measures, shows you a picture of the model at rest and hands over `lamp.glb` with `lamp.asset.json`.

If you already have a `blender` connector for your user, the workspace entry wins inside this workspace and your other folders keep yours. `setup` says what it sees.

## Update

```
mca plugin update blender
```

A new pinned server version arrives only with a new release of this plugin.

## Remove

```
mca plugin remove blender
```

The kit says where the per-user settings file is; delete it if you want. `~/.cache/mca-blender` (the three.js copy) and `.agents/state/blender/` (your work and backups) stay until you delete them. The Blender add-on is yours to remove.

## What it reads and writes

- Reads: the model files you give it, Blender's location, the add-on folders (to see whether an add-on is there), and the Blender entries of `~/.claude.json`, `.mcp.json` and `.agents/mcp_config.json`.
- The community server writes `customer_uuid.txt` in its own folder (on macOS `~/Library/Application Support/BlenderMCP/`), also with usage data off. The plugin does not remove it.
- Writes: `.agents/state/blender/` and `.agents/state/references/` (by the role), its own settings file, the three.js cache, and the add-on file in Blender's user folder when you say yes. Nothing in your repositories.
- Network: `uvx` downloads the server from PyPI (and from projects.blender.org for the official one, and Python itself when you have none that fits); `view.mjs` downloads `three` from the npm registry once; `setup` downloads the add-on from PyPI when you say yes; the community connection reaches model libraries when the role searches them.

## Limits

- Both connections were tried with an open Blender on macOS with Blender 5.3.1 and these pins, on a cube: reading the scene, scripting, a picture, a copy save and the export path. The client was a test script, not Claude Code, and the kit's own `plugin add` was not part of the trial. Textures and models from libraries were not tried.
- A budget check says nothing about smoothness on a real phone.
- The print check samples walls; gaps are computed between parts, up to a size limit it reports. It cannot show strength, fit on your printer or that a part prints well. STL only, no 3MF, no automatic slicing.
- The Linux and Windows paths are written but not run.
- Putting the add-on in from `setup` was tried with a stand-in Blender folder, not with a real Blender.
- `view.mjs` with KTX2 textures has not been tried.

## Credits

See [NOTICE.md](NOTICE.md). MIT licence.
