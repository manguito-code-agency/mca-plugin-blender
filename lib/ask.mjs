import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";

const YES = /^(y|yes)$/i;
const DROP_MS = 100;
const CTRL_C = "\x03";

export const AGENT_MARKERS = [
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ID",
  "ANTIGRAVITY_AGENT",
  "ANTIGRAVITY_CONVERSATION_ID",
];

async function dropWaiting(input) {
  let stopped = false;
  const drop = (typed) => {
    stopped ||= String(typed).includes(CTRL_C);
  };
  input.setRawMode?.(true);
  input.on("data", drop);
  input.resume();
  await sleep(DROP_MS);
  input.off("data", drop);
  input.setRawMode?.(false);
  input.pause();
  return !stopped && !input.readableEnded;
}

export async function confirm(
  question,
  { enter = true, input = process.stdin, output = process.stdout } = {},
) {
  if (!(await dropWaiting(input))) return null;
  return new Promise((done) => {
    const reader = createInterface({ input, output });
    let answer = null;
    reader.on("line", (line) => {
      const typed = line.trim();
      answer = typed === "" ? enter : YES.test(typed);
      reader.close();
    });
    reader.on("SIGINT", () => reader.close());
    reader.on("close", () => {
      if (answer === null) output.write("\n");
      done(answer);
    });
    reader.setPrompt(question);
    reader.prompt();
  });
}

export const terminalAsk = ({
  env = process.env,
  input = process.stdin,
  output = process.stdout,
} = {}) =>
  input.isTTY && output.isTTY && !AGENT_MARKERS.some((name) => env[name])
    ? confirm
    : undefined;
