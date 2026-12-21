import express from "express";
import { createReadStream, createWriteStream, existsSync, mkdirSync } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import Busboy from "busboy";
import { buildApk, MAX_BYTES, resolveTools } from "./apk.mjs";
import { safeAssetPath } from "./apk-shared.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(root, "dist");

let busy = false;

export function createApp() {
  const app = express();
  app.disable("x-powered-by");

  app.get("/api/health", (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.get("/api/openverse-image/:id", async (req, res) => {
    const id = String(req.params.id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      res.status(400).json({ error: "Unknown image." });
      return;
    }
    try {
      const image = await fetchOpenverseImage(id);
      res.status(200);
      res.setHeader("Content-Type", image.type);
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.send(image.bytes);
    } catch {
      res.status(502).json({ error: "Could not fetch that image." });
    }
  });

  app.post("/api/apk", async (req, res) => {
    if (busy) {
      res.status(429).json({ error: "Another APK is being built. Try again in a moment." });
      return;
    }
    const tools = resolveTools();
    if (!tools) {
      res.status(503).json({ error: "APK export is not available on this server." });
      return;
    }
    busy = true;
    const job = await mkdtemp(path.join(tmpdir(), "branches-job-"));
    try {
      const uploaded = await receiveUpload(req, path.join(job, "www"));
      const outPath = path.join(job, "branches.apk");
      const built = await buildApk({
        wwwDir: path.join(job, "www"),
        label: uploaded.label,
        appId: uploaded.appId,
        outPath,
        tools,
      });
      const info = await stat(outPath);
      const filename = `${filenameFromLabel(built.label)}.apk`;
      res.status(200);
      res.setHeader("Content-Type", "application/vnd.android.package-archive");
      res.setHeader("Content-Length", String(info.size));
      res.setHeader("Content-Disposition", contentDisposition(filename));
      res.setHeader("Cache-Control", "no-store");
      await pipeline(createReadStream(outPath), res);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not build the APK.";
      const status = /larger than|Invalid file|missing its viewer/.test(message) ? 400 : 500;
      if (!res.headersSent) res.status(status).json({ error: message });
      else res.destroy();
    } finally {
      busy = false;
      await rm(job, { recursive: true, force: true });
    }
  });

  if (existsSync(distDir)) {
    app.use(express.static(distDir, { index: false, maxAge: "1h" }));
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      if (req.path.startsWith("/api/")) return next();
      res.sendFile(path.join(distDir, "index.html"), (error) => error && next());
    });
  }

  return app;
}

export function startServer(port = Number(process.env.PORT) || 10000) {
  const app = createApp();
  return app.listen(port, "0.0.0.0", () => {
    console.log(`Branches listening on 0.0.0.0:${port}`);
  });
}

async function receiveUpload(req, wwwDir) {
  mkdirSync(path.join(wwwDir, "media"), { recursive: true });
  const fields = {};
  let total = 0;
  let failed = null;
  const writes = [];
  await new Promise((resolve, reject) => {
    const busboy = Busboy({
      headers: req.headers,
      limits: { files: 400, fileSize: MAX_BYTES, fields: 8, fieldSize: 16 * 1024 },
    });
    busboy.on("field", (name, value) => {
      if (name === "label" || name === "appId") fields[name] = value;
    });
    busboy.on("file", (name, stream, info) => {
      let rel;
      try {
        // Busboy keeps only the basename of the filename, so the asset path is the field name.
        rel = safeAssetPath(name === "file" ? info.filename || "" : name);
      } catch (error) {
        failed = error;
        stream.resume();
        return;
      }
      const dest = path.join(wwwDir, rel);
      mkdirSync(path.dirname(dest), { recursive: true });
      const counter = new Transform({
        transform(chunk, _encoding, callback) {
          total += chunk.length;
          if (total > MAX_BYTES) {
            callback(new Error("This export is larger than 120 MB. Remove a video and try again."));
            return;
          }
          callback(null, chunk);
        },
      });
      writes.push(pipeline(stream, counter, createWriteStream(dest)));
    });
    busboy.on("error", reject);
    busboy.on("finish", () => {
      Promise.all(writes)
        .then(() => {
          if (failed) reject(failed);
          else resolve();
        })
        .catch((error) => reject(failed || error));
    });
    req.pipe(busboy);
  });
  if (failed) throw failed;
  if (!fields.appId) throw new Error("Missing project id.");
  return { label: fields.label || "Branches", appId: fields.appId };
}

const OPENVERSE_IMAGE_LIMIT = 8 * 1024 * 1024;

async function fetchOpenverseImage(id) {
  const thumb = await readRemoteImage(`https://api.openverse.org/v1/images/${id}/thumb/?full_size=true`);
  if (thumb) return thumb;
  const detailResponse = await fetch(`https://api.openverse.org/v1/images/${id}/`, {
    headers: { Accept: "application/json" },
    redirect: "error",
  });
  if (!detailResponse.ok) throw new Error("detail");
  const detail = await detailResponse.json();
  const source = typeof detail.url === "string" ? detail.url : "";
  if (!allowedImageUrl(source)) throw new Error("host");
  const original = await readRemoteImage(source);
  if (!original) throw new Error("image");
  return original;
}

function allowedImageUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host === "127.0.0.1" || host === "::1") return false;
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|169\.254\.)/.test(host)) return false;
  return true;
}

async function readRemoteImage(url) {
  const response = await fetch(url, { redirect: "follow", headers: { Accept: "image/*" } });
  if (!response.ok) return null;
  const finalUrl = response.url || url;
  if (!allowedImageUrl(finalUrl) && !finalUrl.startsWith("https://api.openverse.org/")) return null;
  const type = response.headers.get("content-type") || "";
  if (!type.startsWith("image/")) return null;
  const length = Number(response.headers.get("content-length") || "0");
  if (length > OPENVERSE_IMAGE_LIMIT) return null;
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 32 || bytes.length > OPENVERSE_IMAGE_LIMIT) return null;
  return { type: type.split(";")[0], bytes };
}

function filenameFromLabel(label) {
  const slug = label
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "Branches";
}

function contentDisposition(filename) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) startServer();
