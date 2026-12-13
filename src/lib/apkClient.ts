export async function requestApk(options: {
  label: string;
  appId: string;
  html: string;
  files: { path: string; blob: Blob }[];
}): Promise<Blob> {
  const body = new FormData();
  body.set("label", options.label);
  body.set("appId", options.appId);
  body.append("index.html", new File([options.html], "index.html", { type: "text/html" }));
  for (const file of options.files) {
    const base = file.path.split("/").pop() || "media.bin";
    body.append(file.path, new File([file.blob], base, { type: file.blob.type || "application/octet-stream" }));
  }
  const response = await fetch("/api/apk", { method: "POST", body });
  if (!response.ok) {
    let message = `APK export failed (${response.status}).`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      /* The body was not JSON. */
    }
    throw new Error(message);
  }
  return response.blob();
}
