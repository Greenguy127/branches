const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  bmp: "image/bmp",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  ogv: "video/ogg",
};

export function extensionOf(name: string): string {
  const match = name.match(/\.([a-z0-9]{1,8})$/i);
  return match ? match[1].toLowerCase() : "";
}

export function normalizeMime(mime: string, name: string): string {
  if (mime && mime !== "application/octet-stream") return mime;
  return MIME_BY_EXT[extensionOf(name)] || mime || "application/octet-stream";
}

export function isVideoMime(mime: string, name: string): boolean {
  if (mime.startsWith("video/")) return true;
  return /^(mp4|mov|webm|m4v|ogv)$/.test(extensionOf(name));
}

export function acceptedMedia(mime: string, name: string): boolean {
  const type = normalizeMime(mime, name);
  return type.startsWith("image/") || type.startsWith("video/");
}

export function extensionFor(mime: string, name: string): string {
  const fromName = extensionOf(name);
  if (fromName && MIME_BY_EXT[fromName]) return fromName === "jpeg" ? "jpg" : fromName;
  const type = normalizeMime(mime, name);
  const known = Object.entries(MIME_BY_EXT).find(([, value]) => value === type);
  if (known) return known[0] === "jpeg" ? "jpg" : known[0];
  return "bin";
}

export function fileSlug(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "branches";
}

export const HTML_WARN_BYTES = 20 * 1024 * 1024;
export const APK_MAX_BYTES = 120 * 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function exportWarning(totalBytes: number): string | null {
  if (totalBytes <= HTML_WARN_BYTES) return null;
  return `This file is about ${formatBytes(totalBytes)}. HTML export embeds every video and can fail on a phone. An APK stores the files directly and can take up to ${formatBytes(APK_MAX_BYTES)}.`;
}
