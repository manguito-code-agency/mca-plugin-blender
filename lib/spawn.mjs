import { spawn as nodeSpawn } from "node:child_process";
import { join } from "node:path";

const MAX_OUTPUT = 1024 * 1024;
const GRACE_MS = 2000;
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];

export function killTree(child, { platform, env, spawn }) {
  try {
    if (platform !== "win32") return process.kill(-child.pid, "SIGKILL");
    const tool = join(
      env?.SYSTEMROOT || "C:\\Windows",
      "System32",
      "taskkill.exe",
    );
    const killer = spawn(tool, ["/T", "/F", "/PID", String(child.pid)], {
      shell: false,
      windowsHide: true,
      stdio: "ignore",
    });
    killer.on("error", () => child.kill("SIGKILL"));
  } catch {
    child.kill("SIGKILL");
  }
}

export function run(
  program,
  args,
  {
    cwd,
    env,
    timeoutMs = 60000,
    maxBytes = MAX_OUTPUT,
    graceMs = GRACE_MS,
    platform = process.platform,
    spawn = nodeSpawn,
  } = {},
) {
  return new Promise((done) => {
    let output = Buffer.alloc(0);
    let timedOut = false;
    let signal = null;
    let grace;
    let settled = false;
    const child = spawn(program, args, {
      cwd,
      env,
      shell: false,
      windowsHide: true,
      detached: platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const keep = (chunk) => {
      output = Buffer.concat([output, chunk]).subarray(-maxBytes);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const finish = (code, problem = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(grace);
      SIGNALS.forEach((name) => process.off(name, interrupt));
      const text = `${output.toString("utf8")}${problem}`;
      done({ code, timedOut, signal, output: text });
    };
    const stop = () => {
      killTree(child, { platform, env, spawn });
      grace ??= setTimeout(() => {
        child.unref?.();
        release(null);
      }, graceMs);
    };
    const release = (code) => {
      child.stdout.destroy();
      child.stderr.destroy();
      finish(code);
    };
    const interrupt = (name) => {
      signal = name;
      stop();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    SIGNALS.forEach((name) => process.on(name, interrupt));
    child.on("error", (error) => finish(null, error.message));
    child.on("exit", (code) => {
      if (timedOut || signal) return;
      clearTimeout(timer);
      grace = setTimeout(() => {
        killTree(child, { platform, env, spawn });
        release(code);
      }, graceMs);
    });
    child.on("close", (code) => finish(code));
  });
}
