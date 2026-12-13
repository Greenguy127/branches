import { extensionOf } from "./media";

/**
 * Chromium only finishes a file share when both the extension and the MIME
 * type are on its allowlist (FILE_TYPES.md). `canShare()` often still returns
 * true for an APK, then `share()` fails. `.zip` and `application/octet-stream`
 * are rejected the same way. `.html` / `text/html` and `.txt` / `text/plain` are allowed.
 */
const SHAREABLE: { ext: string; type: string }[] = [
  { ext: "html", type: "text/html" },
  { ext: "htm", type: "text/html" },
  { ext: "shtml", type: "text/html" },
  { ext: "shtm", type: "text/html" },
  { ext: "ehtml", type: "text/html" },
  { ext: "txt", type: "text/plain" },
  { ext: "text", type: "text/plain" },
  { ext: "pdf", type: "application/pdf" },
];

export function chromiumShareable(name: string, type: string): boolean {
  const ext = extensionOf(name);
  return SHAREABLE.some((pair) => pair.ext === ext && pair.type === type);
}

export interface SharePlan {
  file: File;
  /** Shown when the shared name is not the real filename. */
  note: string | null;
}

export function sharePlanFor(filename: string, blob: Blob): SharePlan {
  const type = blob.type || "application/octet-stream";
  if (chromiumShareable(filename, type)) {
    return { file: new File([blob], filename, { type }), note: null };
  }
  const sharedName = filename.toLowerCase().endsWith(".txt") ? filename : `${filename}.txt`;
  const ext = extensionOf(filename) || "apk";
  return {
    file: new File([blob], sharedName, { type: "text/plain" }),
    note: `This browser won't send a .${ext} file to the share sheet. Google Drive will save it as ${sharedName}. In Drive, rename it to ${filename} before you install it.`,
  };
}

export function downloadsMessage(filename: string): string {
  return `Saved to your Downloads folder as ${filename}. Open it with the Files app.`;
}

export function unsupportedShareMessage(): string {
  return "This browser can't open the share sheet, so Google Drive isn't listed here. Download the file, then add it to Drive from the Files app.";
}

export function canOfferShare(
  file: File,
  probe: (data: { files: File[] }) => boolean = defaultCanShare,
): boolean {
  try {
    return probe({ files: [file] });
  } catch {
    return false;
  }
}

function defaultCanShare(data: { files: File[] }): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
    return false;
  }
  return navigator.canShare({ files: data.files });
}

export function downloadToPhone(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read a file."));
    reader.readAsDataURL(blob);
  });
}
