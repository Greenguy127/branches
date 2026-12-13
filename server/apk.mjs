import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, symlink, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { escapeXml, packageNameFor, sanitizeLabel } from "./apk-shared.mjs";

export { packageNameFor, sanitizeLabel };

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const MAX_BYTES = 120 * 1024 * 1024;

export function resolveTools(env = process.env) {
  const buildTools = firstExisting(
    env.ANDROID_BUILD_TOOLS,
    "/opt/branches/tools",
    "/tmp/branches-android/android-14",
  );
  const androidJar = firstExisting(
    env.ANDROID_JAR,
    "/opt/branches/android.jar",
    "/tmp/branches-android/android-34/android.jar",
  );
  if (!buildTools || !androidJar) return null;
  const aapt2 = path.join(buildTools, "aapt2");
  const zipalign = path.join(buildTools, "zipalign");
  const apksigner = path.join(buildTools, "apksigner");
  if (!existsSync(aapt2) || !existsSync(zipalign) || !existsSync(apksigner) || !existsSync(androidJar)) {
    return null;
  }
  const aapt = path.join(buildTools, "aapt");
  const d8 = path.join(buildTools, "d8");
  return {
    buildTools,
    androidJar,
    aapt2,
    aapt: existsSync(aapt) ? aapt : null,
    zipalign,
    apksigner,
    d8: existsSync(d8) ? d8 : null,
    classesDex: env.BRANCHES_CLASSES_DEX || "",
    icon: env.BRANCHES_ICON || path.join(repoRoot, "android", "ic_launcher.png"),
    keystore: env.BRANCHES_KEYSTORE || "",
    storePass: env.BRANCHES_KEYSTORE_PASS || "android",
    keyPass: env.BRANCHES_KEY_PASS || "android",
    alias: env.BRANCHES_KEY_ALIAS || "branches",
  };
}

export async function buildApk({ wwwDir, label, appId, outPath, tools }) {
  const resolved = tools || resolveTools();
  if (!resolved) throw new Error("APK tools are not installed on this server.");
  if (!existsSync(path.join(wwwDir, "index.html"))) throw new Error("The export is missing its viewer.");
  const work = await mkdtemp(path.join(tmpdir(), "branches-apk-"));
  try {
    const classesDex = await ensureDex(resolved, work);
    if (!existsSync(resolved.icon)) throw new Error("Launcher icon is missing.");
    const appLabel = sanitizeLabel(label);
    const packageName = packageNameFor(appId);
    await mkdir(path.join(work, "res", "values"), { recursive: true });
    await mkdir(path.join(work, "res", "drawable"), { recursive: true });
    await writeFile(
      path.join(work, "res", "values", "strings.xml"),
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <string name="app_name">${escapeXml(appLabel)}</string>\n</resources>\n`,
    );
    await copyFile(resolved.icon, path.join(work, "res", "drawable", "ic_launcher.png"));
    await writeFile(path.join(work, "AndroidManifest.xml"), manifestXml(packageName));
    const compiled = path.join(work, "compiled");
    await mkdir(compiled);
    await run(resolved.aapt2, [
      "compile",
      "-o",
      compiled,
      path.join(work, "res", "values", "strings.xml"),
      path.join(work, "res", "drawable", "ic_launcher.png"),
    ]);
    const flats = (await readdir(compiled)).filter((name) => name.endsWith(".flat")).map((name) => path.join(compiled, name));
    const linked = path.join(work, "linked.apk");
    await run(resolved.aapt2, [
      "link",
      "-o",
      linked,
      "--manifest",
      path.join(work, "AndroidManifest.xml"),
      "-I",
      resolved.androidJar,
      "--min-sdk-version",
      "21",
      "--target-sdk-version",
      "33",
      ...flats,
    ]);
    const unsigned = path.join(work, "unsigned.apk");
    await copyFile(linked, unsigned);
    const dexEntry = path.join(work, "classes.dex");
    if (path.resolve(classesDex) !== path.resolve(dexEntry)) await copyFile(classesDex, dexEntry);
    await run("zip", ["-q", "-j", "-g", unsigned, dexEntry]);
    const packAssets = path.join(work, "pack", "assets");
    await mkdir(packAssets, { recursive: true });
    await symlink(path.resolve(wwwDir), path.join(packAssets, "www"));
    await run(
      "zip",
      [
        "-q",
        "-r",
        "-g",
        "-n",
        ".mp4:.webm:.mov:.m4v:.jpg:.jpeg:.png:.gif:.webp:.bin:.heic:.heif",
        unsigned,
        "assets",
      ],
      { cwd: path.join(work, "pack") },
    );
    const aligned = path.join(work, "aligned.apk");
    await run(resolved.zipalign, ["-p", "-f", "4", unsigned, aligned]);
    await run(resolved.zipalign, ["-c", "-p", "4", aligned]);
    const keystore = await ensureKeystore(resolved, work);
    await run(resolved.apksigner, [
      "-JXmx128M",
      "sign",
      "--ks",
      keystore,
      "--ks-pass",
      `pass:${resolved.storePass}`,
      "--key-pass",
      `pass:${resolved.keyPass}`,
      "--ks-key-alias",
      resolved.alias,
      "--v1-signing-enabled",
      "true",
      "--v2-signing-enabled",
      "true",
      "--v3-signing-enabled",
      "false",
      "--out",
      outPath,
      aligned,
    ]);
    return { packageName, label: appLabel, outPath };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function verifyApk(apkPath, tools, expected = {}) {
  const resolved = tools || resolveTools();
  if (!resolved) throw new Error("APK tools are not installed.");
  const signed = await capture(resolved.apksigner, ["-JXmx128M", "verify", "--verbose", apkPath]);
  if (signed.code !== 0) throw new Error(signed.stderr || "apksigner verify failed");
  if (!signed.stdout.includes("Verified using v1 scheme (JAR signing): true")) {
    throw new Error(`APK is missing a v1 signature\n${signed.stdout}`);
  }
  if (!signed.stdout.includes("Verified using v2 scheme (APK Signature Scheme v2): true")) {
    throw new Error(`APK is missing a v2 signature\n${signed.stdout}`);
  }
  await run(resolved.zipalign, ["-c", "-p", "4", apkPath]);
  if (resolved.aapt) {
    const badging = await capture(resolved.aapt, ["dump", "badging", apkPath]);
    const text = `${badging.stdout}\n${badging.stderr}`;
    if (badging.code !== 0) throw new Error(text);
    if (expected.label && !text.includes(`application-label:'${expected.label}'`)) {
      throw new Error(`APK label mismatch\n${text}`);
    }
    if (expected.packageName && !text.includes(`name='${expected.packageName}'`)) {
      throw new Error(`APK package mismatch\n${text}`);
    }
    if (!text.includes("launchable-activity:")) throw new Error(text);
  }
  const listing = await capture("unzip", ["-lv", apkPath]);
  const entryName = (line) => line.trim().split(/\s+/).at(-1);
  const names = listing.stdout.split("\n").map(entryName);
  const resourceLine = listing.stdout.split("\n").find((line) => entryName(line) === "resources.arsc");
  if (!resourceLine || !resourceLine.includes("Stored")) {
    throw new Error(`resources.arsc must be stored uncompressed\n${listing.stdout}`);
  }
  if (!names.includes("classes.dex")) throw new Error(`APK is missing classes.dex\n${listing.stdout}`);
  if (!names.includes("assets/www/index.html")) throw new Error("APK is missing the viewer");
  if (expected.marker) {
    const html = await capture("unzip", ["-p", apkPath, "assets/www/index.html"]);
    if (!html.stdout.includes(expected.marker)) throw new Error("Viewer HTML missing from the APK");
  }
  return true;
}

function manifestXml(packageName) {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="${packageName}"
    android:versionCode="1"
    android:versionName="1.0">
    <uses-sdk android:minSdkVersion="21" android:targetSdkVersion="33"/>
    <application
        android:label="@string/app_name"
        android:icon="@drawable/ic_launcher"
        android:theme="@android:style/Theme.Black.NoTitleBar.Fullscreen"
        android:hardwareAccelerated="true"
        android:allowBackup="false">
        <activity
            android:name="app.branches.viewer.MainActivity"
            android:label="@string/app_name"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden|screenLayout|smallestScreenSize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN"/>
                <category android:name="android.intent.category.LAUNCHER"/>
            </intent-filter>
        </activity>
    </application>
</manifest>
`;
}

async function ensureDex(tools, work) {
  if (tools.classesDex && existsSync(tools.classesDex)) return tools.classesDex;
  const cache = path.join(tmpdir(), "branches-viewer-classes.dex");
  if (existsSync(cache)) return cache;
  if (!tools.d8) throw new Error("classes.dex is not built and d8 is unavailable.");
  const classes = path.join(work, "javac");
  await mkdir(classes, { recursive: true });
  const sources = [
    path.join(repoRoot, "android", "MainActivity.java"),
    path.join(repoRoot, "android", "BackResult.java"),
  ];
  await run("javac", [
    "--release",
    "8",
    "-Xlint:-options",
    "-classpath",
    tools.androidJar,
    "-d",
    classes,
    ...sources,
  ]);
  const classDir = path.join(classes, "app", "branches", "viewer");
  const classFiles = (await readdir(classDir)).filter((name) => name.endsWith(".class")).map((name) => path.join(classDir, name));
  const outDir = path.join(work, "dex");
  await mkdir(outDir);
  await run(tools.d8, ["--min-api", "21", "--lib", tools.androidJar, "--output", outDir, ...classFiles]);
  await copyFile(path.join(outDir, "classes.dex"), cache);
  return cache;
}

async function ensureKeystore(tools, work) {
  if (tools.keystore && existsSync(tools.keystore)) return tools.keystore;
  const keystore = path.join(work, "debug.keystore");
  await run("keytool", [
    "-genkeypair",
    "-keystore",
    keystore,
    "-storepass",
    tools.storePass,
    "-keypass",
    tools.keyPass,
    "-alias",
    tools.alias,
    "-keyalg",
    "RSA",
    "-keysize",
    "2048",
    "-validity",
    "10000",
    "-dname",
    "CN=Branches Debug, OU=Branches, O=Branches, L=NA, ST=NA, C=US",
  ]);
  return keystore;
}

function firstExisting(...candidates) {
  return candidates.find((candidate) => candidate && existsSync(candidate)) || null;
}

function run(command, args, options = {}) {
  return capture(command, args, options).then((result) => {
    if (result.code !== 0) {
      const detail = (result.stderr || result.stdout || "").trim();
      throw new Error(`${path.basename(command)} failed${detail ? `\n${detail}` : ""}`);
    }
    return result;
  });
}

function capture(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.length > 200_000) stdout = stdout.slice(-100_000);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}
