import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildApk, packageNameFor, resolveTools, verifyApk } from "../server/apk.mjs";
import { escapeXml, safeAssetPath, sanitizeLabel } from "../server/apk-shared.mjs";
import { createApp } from "../server/index.mjs";

describe("apk helpers", () => {
  it("rejects paths that escape the viewer assets", () => {
    expect(safeAssetPath("index.html")).toBe("index.html");
    expect(safeAssetPath("media/abc-def.gif")).toBe("media/abc-def.gif");
    expect(() => safeAssetPath("../secret")).toThrow(/Invalid/);
    expect(() => safeAssetPath("media/../../etc/passwd")).toThrow(/Invalid/);
    expect(() => safeAssetPath("assets/www/index.html")).toThrow(/Invalid/);
  });

  it("escapes labels and builds a stable package name", () => {
    expect(sanitizeLabel("  Smoke & Test  ")).toBe("Smoke & Test");
    expect(escapeXml("A & B <C>")).toBe("A &amp; B &lt;C&gt;");
    expect(packageNameFor("same")).toBe(packageNameFor("same"));
    expect(packageNameFor("same")).not.toBe(packageNameFor("other"));
    expect(packageNameFor("same")).toMatch(/^app\.branches\.p[0-9a-f]{8}$/);
  });
});

const tools = resolveTools();

describe("apk packaging", () => {
  it.skipIf(!tools)("builds, signs, and serves a real APK", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "branches-apk-test-"));
    const server = createApp().listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      const health = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(await health.json()).toEqual({ ok: true });

      const html = "<!doctype html><title>Packed</title><p id=\"current\">Square 1</p>";
      const body = new FormData();
      body.set("label", "Smoke & Test");
      body.set("appId", "packed-project");
      body.append("index.html", new File([html], "index.html", { type: "text/html" }));
      body.append("media/clip.gif", new File([Buffer.from("GIF89a")], "clip.gif", { type: "image/gif" }));
      const response = await fetch(`http://127.0.0.1:${port}/api/apk`, { method: "POST", body });
      expect(response.status, await response.clone().text()).toBe(200);
      const bytes = Buffer.from(await response.arrayBuffer());
      const apkPath = path.join(dir, "out.apk");
      await writeFile(apkPath, bytes);
      await verifyApk(apkPath, tools, {
        label: "Smoke & Test",
        packageName: packageNameFor("packed-project"),
        marker: "Square 1",
      });
      const gif = await capture("unzip", ["-p", apkPath, "assets/www/media/clip.gif"]);
      expect(gif).toBe("GIF89a");

      await expect(
        buildApk({
          wwwDir: path.join(dir, "missing"),
          label: "Nope",
          appId: "x",
          outPath: path.join(dir, "direct.apk"),
          tools,
        }),
      ).rejects.toThrow(/viewer/);
    } finally {
      server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

function capture(command, args) {
  return new Promise((resolve, reject) => {
    import("node:child_process").then(({ spawn }) => {
      const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
      });
      child.on("error", reject);
      child.on("close", (code) => {
        if (code === 0) resolve(stdout);
        else reject(new Error(`${command} exited ${code}`));
      });
    });
  });
}
