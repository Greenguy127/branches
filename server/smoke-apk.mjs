import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildApk, packageNameFor, resolveTools, verifyApk } from "./apk.mjs";

const tools = resolveTools();
if (!tools) {
  console.error("Android build tools were not found. Set ANDROID_BUILD_TOOLS and ANDROID_JAR.");
  process.exit(1);
}

const dir = await mkdtemp(path.join(tmpdir(), "branches-smoke-"));
const label = "Smoke & Test";
const appId = "smoke-project";
try {
  const www = path.join(dir, "www");
  await mkdir(path.join(www, "media"), { recursive: true });
  await writeFile(
    path.join(www, "index.html"),
    "<!doctype html><title>Smoke</title><p id=\"current\">Square 1</p>",
  );
  await writeFile(path.join(www, "media", "clip.gif"), Buffer.from("GIF89a"));
  const outPath = path.join(dir, "smoke.apk");
  const built = await buildApk({ wwwDir: www, label, appId, outPath, tools });
  await verifyApk(outPath, tools, {
    label,
    packageName: packageNameFor(appId),
    marker: "Square 1",
  });
  if (built.packageName !== packageNameFor(appId)) {
    throw new Error(`Unexpected package ${built.packageName}`);
  }
  console.log(`APK smoke test ok (${built.packageName}, label "${built.label}")`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
