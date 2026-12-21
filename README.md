# Branches

Branches is a phone-first web app for building a tree of squares. Each square holds one photo, GIF, or video from the phone gallery. Filling a square asks how many child squares should connect to it. Those children can branch again, to any depth.

Everything a person makes stays on their phone (IndexedDB). The server does not keep a library of projects. It only builds an Android APK when someone exports one, then deletes the temporary files.

## Using it

- **New file** starts a separate tree. Square 1 is the root.
- **Lost World** on the file screen makes a new file and opens it on Square 1. Each world makes a few Openverse searches, mostly for creatures that fit the prehistoric or cosmic theme, shares those pictures across the squares, and keeps the search results for a day so a later world can reuse them if search is rate limited. Scenery pictures stay a small share of the squares. A drawn picture is used only when no downloaded picture is available. A small credit line names the picture, creator, and license. Branch links in that file do not say how many branches there are.
- **Tap** a square to add a photo, GIF, or video, or to replace what is already there. The first time a square is filled, the app asks how many squares should connect to it. `0` is a leaf. Replacing media later does not ask again.
- **Hold** a square to name it or to change that number. A name is optional. If the branches you would drop contain photos or videos, Branches asks before removing them. Square numbers are kept, so Square 7 stays Square 7.
- Each child is labelled from its parent, for example `Branch 2 of 3`. When a square has a name, that name is what the full-screen link says, with the branch number underneath.
- **Double-tap** a square to open it full screen. Branch buttons inside that view open the next square. **Connect to another box** lets you tap any other existing square and adds a link, including back to an earlier square. **Back** (upper left) returns to the previous full-screen square, then to the tree.
- Pinch, drag, or use Fit / + / − when the tree gets large.
- **Save** writes immediately. Edits also autosave on this phone.
- **Export** makes a viewer with no editing:
  - **HTML** is one file, with media embedded, that opens offline in a browser.
  - **APK** is an installable Android app that opens straight into the same full-screen viewer.

The APK is signed with a debug key created when the server image is built. Android will ask you to allow installs from unknown sources. Installing another export of the same file replaces that app. After the site is redeployed, the signing key changes, so uninstall the old app before installing a new export.

When an export is ready, a sheet shows the file name and size. **Save to Drive / Share…** opens the Android share sheet, where Google Drive is one of the choices. **Download to phone** puts the real file in the Downloads folder and says so (open it in the Files app). Chrome will not share an `.apk` on that sheet, so the Drive copy is named `Name.apk.txt`; rename it to `Name.apk` in Drive before installing. The HTML file is shared under its real name. If the browser has no share sheet, the Drive button is hidden.

Large videos make HTML exports heavy (they are embedded as base64) and can fail on a phone. APK export stores the files and accepts up to 120 MB. One APK is built at a time. JPEG, PNG, GIF, WEBP, and MP4 are the formats that play reliably; some phone formats such as HEIC may not render in every browser or in the Android viewer.

## Develop

```bash
npm install
npm test
npm run dev
```

The app is at <http://localhost:5173>. The API (health check and APK export) runs on port 8787 and Vite proxies `/api` to it.

APK export needs Android build-tools, `android.jar`, Java, and `zip`. Fetch the SDK pieces the server already looks for:

```bash
sh scripts/fetch-android-tools.sh /tmp/branches-android
```

`npm test` runs the APK integration test when those tools are present, and skips it otherwise. `node server/smoke-apk.mjs` always builds a tiny APK and checks it with `apksigner`, `zipalign`, and `aapt`.

## How the APK is built

There is no Gradle build on the server (that does not fit in 512 MB of RAM). The Docker image compiles a small WebView app once:

- `android/MainActivity.java` loads `file:///android_asset/www/index.html`
- `d8` produces `classes.dex`
- a debug keystore is generated with `keytool` during the image build and is not committed

On export, the browser uploads the viewer HTML and media to `POST /api/apk`. The server writes them to disk, then:

1. `aapt2` links a manifest whose app label is the project name and whose package id is derived from the project id
2. `zip` adds `classes.dex` and `assets/www/` without loading the media into Node
3. `zipalign` aligns the archive
4. `apksigner` signs it with JAR (v1) and APK Signature Scheme v2, using a 128 MB Java heap (`-JXmx128M`, because the stock apksigner script otherwise asks for 1 GB)

The response is streamed from disk. The project name is the launcher label.

## Deploy on Render

Use a **Web Service**, runtime **Docker**, from this repo.

| Setting | Value |
| --- | --- |
| Dockerfile | `./Dockerfile` |
| Docker context | repository root |
| Instance type | **Free** (512 MB RAM) |
| Health check path | `/api/health` |
| Port | the process listens on `0.0.0.0:$PORT` |

Render sets `PORT` (often `10000`) and routes public traffic there. Do not set a different `PORT` unless the service port matches it. No other environment variables are required. Do not attach a persistent disk: user media never needs one, and the free plan does not support disks.

`render.yaml` describes the same service. Free web services sleep after about 15 minutes without traffic, so the first request after that waits for a cold start. The first APK export after a cold start also waits for Java and `aapt2` to start.

Local image check:

```bash
docker build -t branches .
docker run --rm -p 10000:10000 branches
```

Then open <http://localhost:10000> and <http://localhost:10000/api/health> (`{"ok":true}`).

The image build runs the unit tests, compiles the WebView dex, generates the debug key, and refuses to finish if `server/smoke-apk.mjs` cannot produce a valid signed APK.
