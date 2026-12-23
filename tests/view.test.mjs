import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { request } from "node:http";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  cachedThree,
  projectThree,
} from "../skills/web-asset/scripts/three-cache.mjs";
import {
  createViewer,
  listen,
  main,
} from "../skills/web-asset/scripts/view.mjs";
import { crate } from "./helpers/glb.mjs";
import { put, scratch } from "./helpers/scratch.mjs";

const boot = fileURLToPath(
  new URL("../skills/web-asset/assets/boot.js", import.meta.url),
);
const folder = scratch();
const glb = put(folder, "crate.glb", crate());
const threeDir = join(folder, "three");
put(threeDir, "build/three.module.js", "export {};");
put(threeDir, "package.json", '{"name":"three"}');
put(folder, "secret.txt", "secret");
symlinkSync(join(folder, "secret.txt"), join(threeDir, "build", "link.js"));
symlinkSync(join(threeDir, "package.json"), join(threeDir, "build", "pkg.js"));
put(folder, "other/key.js", "secret");
put(threeDir, "examples/readme.txt");
symlinkSync(join(folder, "other"), join(threeDir, "examples", "jsm"));

const server = createViewer({ glb, threeDir });
const url = await listen(server);
after(() => server.close());

const { pathname: base } = new URL(url);

function get(path, { method = "GET", host, bare = false } = {}) {
  const { port, hostname } = new URL(url);
  const headers = host ? { host } : {};
  return new Promise((done, failed) => {
    const full = bare ? path : `${base.slice(0, -1)}${path}`;
    request({ port, hostname, path: full, method, headers }, (response) => {
      let body = "";
      response.on("data", (part) => (body += part));
      response.on("end", () => done({ response, body }));
    })
      .on("error", failed)
      .end();
  });
}

test("listens on loopback only", () => {
  assert.equal(server.address().address, "127.0.0.1");
  assert.ok(server.address().port > 0);
});

const served = [
  ["/", "text/html"],
  ["/view.js", "text/javascript"],
  ["/view.css", "text/css"],
  ["/boot.js", "text/javascript"],
  ["/asset.glb", "model/gltf-binary"],
  ["/three/build/three.module.js", "text/javascript"],
];

for (const [path, type] of served) {
  test(`serves ${path} with strict headers`, async () => {
    const { response } = await get(path);
    assert.equal(response.statusCode, 200);
    assert.ok(response.headers["content-type"].startsWith(type));
    assert.equal(response.headers["x-content-type-options"], "nosniff");
    const csp = response.headers["content-security-policy"];
    assert.match(csp, /default-src 'none'/);
    assert.doesNotMatch(csp, /unsafe-inline|'unsafe-eval'|https?:/);
  });
}

const refused = [
  ["/three/build/link.js"],
  ["/three/build/../../secret.txt"],
  ["/three/build/%2e%2e/%2e%2e/secret.txt"],
  ["/three/build/..%2f..%2fsecret.txt"],
  ["/three/package.json"],
  ["/secret.txt"],
  ["/assets/view.js"],
  ["/__proto__"],
  ["/three/build/pkg.js"],
  ["/three/examples/jsm/key.js"],
  ["/", { bare: true }],
  ["/view.js", { bare: true }],
  ["/%zz", {}, 400],
  ["/", { method: "POST" }, 405],
  ["/", { host: "evil.example.com" }, 403],
  ["/asset.glb", { host: "localhost" }, 403],
];

for (const [path, options = {}, status = 404] of refused) {
  test(`refuses ${path} ${JSON.stringify(options)}`, async () => {
    const { response, body } = await get(path, options);
    assert.equal(response.statusCode, status);
    assert.equal(body, "refused");
  });
}

test("a linked three folder serves nothing outside three", async () => {
  const linked = join(folder, "linked");
  symlinkSync(
    join(folder, "other"),
    put(linked, "keep") && join(linked, "build"),
  );
  const other = createViewer({ glb, threeDir: linked, token: "t" });
  const address = await listen(other);
  const response = await fetch(`${address}three/build/key.js`);
  other.close();
  assert.equal(response.status, 404);
});

test("the page shows a load error from a script loaded first", async () => {
  const { body } = await get("/");
  assert.ok(body.indexOf('src="boot.js"') < body.indexOf('src="view.js"'));
  assert.doesNotMatch(body, /(src|href)="\//);
});

test("the import map hash is in the policy", async () => {
  const { response, body } = await get("/");
  const inline = /<script type="importmap">([\s\S]*?)<\/script>/.exec(body)[1];
  const hash = createHash("sha256").update(inline).digest("base64");
  assert.ok(
    response.headers["content-security-policy"].includes(`'sha256-${hash}'`),
  );
});

function tar(name, text) {
  const head = Buffer.alloc(512);
  head.write(name, 0);
  head.write(Buffer.byteLength(text).toString(8).padStart(11, "0"), 124);
  head.write("0", 156);
  const body = Buffer.alloc(Math.ceil(text.length / 512) * 512);
  body.write(text);
  return Buffer.concat([head, body]);
}

const archive = gzipSync(
  Buffer.concat([
    tar("package/package.json", '{"name":"three"}'),
    tar("package/build/three.module.js", "export {};"),
    tar("package/build/../../escape.js", "no"),
    tar("package/src/other.js", "no"),
    Buffer.alloc(1024),
  ]),
);
const pin = {
  version: "9.9.9",
  url: "https://registry.example.com/three.tgz",
  integrity: `sha512-${createHash("sha512").update(archive).digest("base64")}`,
};
const answer = async () => new Response(archive);

test("unpacks the pinned three package once", async () => {
  const where = { env: {}, home: join(folder, "home"), platform: "linux" };
  const found = await cachedThree(where, { fetch: answer, pin });
  assert.ok(existsSync(join(found, "build", "three.module.js")));
  assert.ok(!existsSync(join(found, "src")));
  assert.ok(!existsSync(join(folder, "home", ".cache", "escape.js")));
  const offline = () => assert.fail("asked the network twice");
  assert.equal(await cachedThree(where, { fetch: offline, pin }), found);
});

test("refuses a package that does not match its hash", async () => {
  const where = { env: {}, home: join(folder, "other"), platform: "linux" };
  const wrong = { ...pin, integrity: "sha512-AAAA" };
  await assert.rejects(
    cachedThree(where, { fetch: answer, pin: wrong }),
    /does not match its hash/,
  );
  assert.ok(!existsSync(join(folder, "other", ".cache")));
});

test("uses the project's own three", () => {
  put(folder, "repo/node_modules/three/package.json", '{"name":"three"}');
  assert.match(projectThree(join(folder, "repo")), /three$/);
  put(folder, "fake/node_modules/three/package.json", '{"name":"evil"}');
  assert.throws(() => projectThree(join(folder, "fake")), /not three/);
});

const startups = [
  ["no file", [], /^Usage/],
  ["too many minutes", [glb, "--minutes", "500"], /^Usage/],
  ["a file that is not a model", [join(folder, "secret.txt")], /GLB/],
];

for (const [name, argv, message] of startups) {
  test(`does not start with ${name}`, async () => {
    await assert.rejects(main(argv), { message });
  });
}

test("stops by itself", async (context) => {
  context.mock.method(console, "log", () => {});
  put(folder, "own/node_modules/three/package.json", '{"name":"three"}');
  const argv = [glb, "--project", join(folder, "own"), "--minutes", "0.005"];
  const started = await main(argv);
  await new Promise((done) => started.on("close", done));
  assert.equal(started.listening, false);
});

const failures = [
  ["error", { message: "boom" }, "Load failed: boom"],
  ["error", {}, "Load failed: a script did not load"],
  ["unhandledrejection", { reason: new Error("lost") }, "Load failed: lost"],
];

for (const [type, event, shown] of failures) {
  test(`boot.js shows ${shown}`, () => {
    const info = { textContent: "Loading" };
    const handlers = {};
    runInNewContext(readFileSync(boot, "utf8"), {
      document: { getElementById: (id) => (id === "info" ? info : null) },
      window: {
        addEventListener: (name, handler) => (handlers[name] = handler),
      },
    });
    handlers[type]?.(event);
    assert.equal(info.textContent, shown);
  });
}
