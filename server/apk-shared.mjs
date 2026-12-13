import { createHash } from "node:crypto";

export function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function sanitizeLabel(input) {
  const clean = String(input || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  return clean || "Branches";
}

export function packageNameFor(appId) {
  const hex = createHash("sha256").update(String(appId || "branches")).digest("hex").slice(0, 8);
  return `app.branches.p${hex}`;
}

export function safeAssetPath(filename) {
  const norm = String(filename || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  if (!norm || norm.split("/").includes("..")) throw new Error("Invalid file path");
  if (!/^[A-Za-z0-9._/-]+$/.test(norm)) throw new Error("Invalid file path");
  if (norm !== "index.html" && !/^media\/[A-Za-z0-9._-]+$/.test(norm)) {
    throw new Error("Invalid file path");
  }
  return norm;
}
