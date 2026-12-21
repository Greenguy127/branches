import { branchLinkParts, customLinkParts, viewerTitle } from "./tree";
import type { ProjectFile } from "./types";
import { isVideoMime } from "./media";

export interface ViewerSquare {
  id: string;
  number: number;
  caption: string;
  detail: string | null;
  mediaSrc: string | null;
  mediaKind: "image" | "video" | null;
  childLinks: { id: string; label: string; detail: string | null }[];
  credit: string | null;
}

export function toViewerSquares(
  project: ProjectFile,
  srcFor: (mediaId: string) => string | null,
): ViewerSquare[] {
  return Object.values(project.squares)
    .sort((a, b) => a.number - b.number)
    .map((square) => {
      const view = viewerTitle(project, square.id);
      let mediaSrc: string | null = null;
      let mediaKind: "image" | "video" | null = null;
      if (square.media) {
        mediaSrc = srcFor(square.media.id);
        mediaKind = isVideoMime(square.media.mime, square.media.name) ? "video" : "image";
        if (!mediaSrc) {
          mediaKind = null;
        }
      }
      assertSafeSrc(mediaSrc);
      return {
        id: square.id,
        number: square.number,
        caption: view.title,
        detail: view.detail,
        mediaSrc,
        mediaKind,
        credit: square.credit
          ? `${square.credit.title} · ${square.credit.creator} · ${square.credit.license}`
          : null,
        childLinks: [
          ...square.childIds.map((id) => ({ id, ...branchLinkParts(project, id) })),
          ...(square.linkIds ?? []).flatMap((id) =>
            project.squares[id] ? [{ id, ...customLinkParts(project, id) }] : [],
          ),
        ],
      };
    });
}

export function buildViewerHtml(options: {
  title: string;
  rootId: string;
  squares: ViewerSquare[];
}): string {
  const payload = {
    rootId: options.rootId,
    squares: options.squares,
  };
  const json = JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  const title = escapeHtml(options.title || "Branches");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#000000">
<title>${title}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; background: #000; color: #f4f4f4; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  #stage { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; }
  #media { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; background: #000; }
  #media img, #media video { width: 100%; height: 100%; object-fit: contain; background: #000; }
  #empty { color: #9a9a9a; font-size: 22px; text-align: center; padding: 24px; }
  #back { position: fixed; z-index: 5; top: calc(10px + env(safe-area-inset-top)); left: calc(10px + env(safe-area-inset-left)); width: 56px; height: 56px; border-radius: 28px; border: 1px solid #333; background: rgba(0,0,0,.78); color: #fff; font-size: 28px; line-height: 1; }
  #back[hidden] { display: none; }
  #panel { max-height: 46dvh; overflow: auto; padding: 8px 12px calc(12px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 8px; }
  #current { margin: 4px 48px 0 4px; color: #f4f4f4; font-size: 20px; }
  #detail { margin: 2px 48px 4px 4px; color: #9a9a9a; font-size: 14px; }
  #detail[hidden] { display: none; }
  #credit { margin: 2px 8px 4px; color: #7d7d7d; font-size: 12px; line-height: 1.3; }
  #credit[hidden] { display: none; }
  .branch { min-height: 56px; border-radius: 14px; border: 1px solid #2a2a2a; background: #141414; color: #f4f4f4; font-size: 17px; text-align: left; padding: 12px 16px; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; }
  .branch-detail { color: #9a9a9a; font-size: 13px; }
</style>
</head>
<body>
<div id="stage">
  <button id="back" type="button" hidden aria-label="Back">&#8592;</button>
  <div id="media"></div>
  <div id="panel">
    <p id="current"></p>
    <p id="detail" hidden></p>
    <p id="credit" hidden></p>
    <div id="branches"></div>
  </div>
</div>
<script type="application/json" id="branches-data">${json}</script>
<script>
(function () {
  var data = JSON.parse(document.getElementById("branches-data").textContent);
  var byId = {};
  for (var i = 0; i < data.squares.length; i++) byId[data.squares[i].id] = data.squares[i];
  var stack = [data.rootId];
  var backBtn = document.getElementById("back");
  var mediaEl = document.getElementById("media");
  var branchesEl = document.getElementById("branches");
  var currentEl = document.getElementById("current");

  function show() {
    var id = stack[stack.length - 1];
    var sq = byId[id];
    backBtn.hidden = stack.length < 2;
    currentEl.textContent = sq.caption;
    var detailEl = document.getElementById("detail");
    if (sq.detail) {
      detailEl.hidden = false;
      detailEl.textContent = sq.detail;
    } else {
      detailEl.hidden = true;
      detailEl.textContent = "";
    }
    var creditEl = document.getElementById("credit");
    if (sq.credit) {
      creditEl.hidden = false;
      creditEl.textContent = sq.credit;
    } else {
      creditEl.hidden = true;
      creditEl.textContent = "";
    }
    while (mediaEl.firstChild) mediaEl.removeChild(mediaEl.firstChild);
    if (sq.mediaSrc && sq.mediaKind === "video") {
      var video = document.createElement("video");
      video.src = sq.mediaSrc;
      video.controls = true;
      video.loop = true;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      mediaEl.appendChild(video);
    } else if (sq.mediaSrc) {
      var img = document.createElement("img");
      img.src = sq.mediaSrc;
      img.alt = sq.caption;
      mediaEl.appendChild(img);
    } else {
      var empty = document.createElement("div");
      empty.id = "empty";
      empty.textContent = sq.caption;
      mediaEl.appendChild(empty);
    }
    while (branchesEl.firstChild) branchesEl.removeChild(branchesEl.firstChild);
    for (var n = 0; n < sq.childLinks.length; n++) {
      (function (link) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "branch";
        var name = document.createElement("span");
        name.className = "branch-name";
        name.textContent = link.label;
        button.appendChild(name);
        if (link.detail) {
          var sub = document.createElement("span");
          sub.className = "branch-detail";
          sub.textContent = link.detail;
          button.appendChild(sub);
        }
        button.addEventListener("click", function () {
          stack.push(link.id);
          show();
        });
        branchesEl.appendChild(button);
      })(sq.childLinks[n]);
    }
  }

  window.__branchesBack = function () {
    if (stack.length < 2) return false;
    stack.pop();
    show();
    return true;
  };
  backBtn.addEventListener("click", function () { window.__branchesBack(); });
  show();
})();
</script>
</body>
</html>
`;
}

function assertSafeSrc(src: string | null): void {
  if (src == null) return;
  if (src.startsWith("media/") && !src.includes("..")) return;
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(src)) return;
  if (/^data:video\/[a-z0-9.+-]+;base64,/i.test(src)) return;
  throw new Error("Unsupported media source");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
