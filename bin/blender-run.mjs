import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { runBlender } from "../lib/blender.mjs";
import { context } from "../lib/kit.mjs";
import { checkOutputs } from "../lib/outputs.mjs";
import { clean } from "../lib/text.mjs";
import { toolsOf } from "../lib/tools.mjs";

const USAGE =
  "Usage: blender-run.mjs --list | (--tool name | --script file.py) [--blend copy.blend] [--blender path] [--timeout seconds] [-- arguments]";
const SIGNAL_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };

export function parseJob(argv, tools = new Map()) {
  const split = argv.indexOf("--");
  const own = split === -1 ? argv : argv.slice(0, split);
  const { values } = parseArgs({
    args: own,
    options: {
      script: { type: "string" },
      tool: { type: "string" },
      blend: { type: "string" },
      blender: { type: "string" },
      timeout: { type: "string" },
    },
  });
  if (Boolean(values.script) === Boolean(values.tool)) throw new Error(USAGE);
  if (values.tool && !tools.has(values.tool)) {
    throw new Error(`Unknown tool ${values.tool}. See --list.`);
  }
  const timeoutSeconds = Number(values.timeout ?? 300);
  if (!(timeoutSeconds > 0 && timeoutSeconds <= 3600)) {
    throw new Error("--timeout is up to 3600 seconds");
  }
  const scriptArgs = split === -1 ? [] : argv.slice(split + 1);
  const script = values.tool ? tools.get(values.tool) : values.script;
  const [tool] =
    [...tools].find(([, path]) => resolve(path) === resolve(script)) ?? [];
  checkOutputs(scriptArgs, {
    copied: tool?.startsWith("print_") ? undefined : tool,
  });
  return {
    script,
    blend: values.blend,
    blender: values.blender,
    timeoutSeconds,
    scriptArgs,
  };
}

export async function main(argv, where = context(), out = console.log) {
  try {
    const tools = toolsOf(where.pluginDir);
    if (argv.length === 1 && argv[0] === "--list") {
      for (const [name, path] of [...tools].sort()) {
        out(`${name}  blender-${basename(dirname(dirname(path)))}`);
      }
      return 0;
    }
    const result = await runBlender(where, parseJob(argv, tools));
    for (const line of result.output.split("\n")) out(clean(line, 65536));
    if (result.signal) {
      out(`Stopped by ${result.signal}.`);
      return SIGNAL_CODES[result.signal];
    }
    if (result.timedOut) out("Stopped: the time limit was reached.");
    return result.timedOut ? 124 : (result.code ?? 2);
  } catch (error) {
    out(clean(error.message, 500));
    return 2;
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  process.exitCode = await main(process.argv.slice(2));
}
