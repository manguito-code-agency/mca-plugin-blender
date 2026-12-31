# Security, in plain words

**This plugin lets an agent run code inside Blender. That code can do what you can do: read and change your files, start programs, use the network.**

## The two connections

- **Community.** Safe mode is on: each script is checked before it is sent. Safe mode blocks plain Python file, program and network calls. It still lets a script open, save, import and export files anywhere through Blender, so a bad script can read or overwrite your files, and that can lead to running a program. It also lets a script save over your open file, save your preferences and load factory settings. It is a check, not a sandbox, and covers only scripts sent through this connection.
- **Official.** It has no such check. It stops only quitting Blender, loading factory settings or preferences, and `sys.exit`. A script can run programs, use the network, write and delete files and save over your open file. The role has written rules against that, but rules are instructions, not a block. It needs "Allow online access", which lets Blender itself go online too. Choose it only if you accept that.

The role's short tool list applies only to the role. On Claude Code the plugin also asks the kit to deny the paid, sending and updating tools of the community server and the broken `_for_cli` tools of the official one, for every session (see "Blocked tools" in the README). On Antigravity they are written as `disabledTools` of the server, documented there as withheld from the agent and not tried on a real Antigravity. All other tools are open to your main session; there it is only a written rule.

## The local socket

The Blender add-on listens on your machine (port 9876) without a password. While it is on, any program on your machine can use it. Turn the add-on's server off when you are not working. Enable only one of the two add-ons.

## Your files

- The role saves a numbered copy before large edits and never saves over your open file. That is a written rule; keep your own backups.
- A `.blend` file can carry Python. Background runs use factory settings with file scripts disabled. Do not open files you do not trust.
- `view.mjs --project <repo>` serves that repository's installed `three` without checking it. Use it only for repositories you trust.
- The print scripts and the runner's known output options refuse relative paths and existing files. For the copied tools the runner also refuses a folder that is not empty, an export name whose ending does not fit its preset, and `--set` values that change where files are written. A script that writes paths itself is not held to this.
- The time limit and Ctrl-C stop Blender and what it started. A program that left Blender's process group keeps running, and a forced kill of the runner itself (SIGKILL) leaves Blender running.
- Background runs are not sandboxed either: the script the role writes runs with your rights. Your agent's permission prompts are the control there.

## Copied skills

Eight skills and their Python scripts were written by someone else. They were read before copying and are checked against recorded hashes. They run inside Blender with your rights, and the runner starts them with a time limit. The rules about copies, output paths and what may run on your open scene are instructions to the agent, not a block.

## Downloads

- Both servers are pinned (a version or a commit) and their dependencies are frozen at a date. A pinned package can still contain anything: you trust its authors.
- `setup` can put the community add-on into Blender, only in your own terminal (not in an agent's session) and only after a yes. It downloads one pinned package from PyPI, checks the package and the add-on file against recorded SHA-256 sums, and writes that one file into Blender's user add-ons folder. It replaces only that file, when it holds an older version you can read, and keeps it beside the new one. The add-on then runs inside Blender with your rights once you tick it there. One that is already ticked, for example when an older one is replaced, runs at the next start of Blender.
- `three` is fetched at one version and checked against its hash when downloaded (not when you pass `--project`).
- Models from outside are data; their licence is recorded before import.

## What is sent out

The community server's usage data is turned off (`DISABLE_TELEMETRY=true`). Its add-on has its own consent setting in Blender, which you control. Searches in model libraries send the search words to those libraries.

Three things the settings above do not cover:

- The community add-on asks GitHub for its newest version about 5 seconds after each Blender start. The server's `BLENDERMCP_NO_UPDATE_CHECK` does not reach it.
- The add-on's "Update addon" button installs the unpinned main branch. Do not press it.
- `uvx` may also download Python itself.

## Report a problem

Open an issue in this repository, without secrets or private files in it.
