import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Sheet } from "./Sheet";
import { ViewerOverlay } from "./ViewerOverlay";
import { requestApk } from "../lib/apkClient";
import {
  blobToDataUrl,
  canOfferShare,
  downloadToPhone,
  downloadsMessage,
  sharePlanFor,
  unsupportedShareMessage,
} from "../lib/deliver";
import { layoutTree, NODE_H, NODE_W, type TreeLayout } from "../lib/layout";
import {
  APK_MAX_BYTES,
  acceptedMedia,
  exportWarning,
  extensionFor,
  fileSlug,
  formatBytes,
  isVideoMime,
  normalizeMime,
} from "../lib/media";
import { getStore } from "../lib/storage";
import {
  addLink,
  applyBranchCount,
  assignMedia,
  branchDesignation,
  removalPlan,
  removeLink,
  setSquareLabel,
  squareHeading,
  squareTitle,
} from "../lib/tree";
import type { MediaRecord, ProjectFile } from "../lib/types";
import { buildViewerHtml, toViewerSquares } from "../lib/viewerHtml";

type CountDialog = { squareId: string; mode: "first" | "edit" };
type ConfirmRemoval = { squareId: string; count: number; squares: number; mediaCount: number };

export function EditorScreen({
  projectId,
  onBack,
  startInViewer = false,
}: {
  projectId: string;
  onBack: () => void;
  startInViewer?: boolean;
}) {
  const [project, setProject] = useState<ProjectFile | null>(null);
  const [media, setMedia] = useState<MediaRecord[]>([]);
  const [missing, setMissing] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [namingId, setNamingId] = useState<string | null>(null);
  const [countDialog, setCountDialog] = useState<CountDialog | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRemoval | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [pickFrom, setPickFrom] = useState<string | null>(null);
  const pickFromRef = useRef<string | null>(null);
  pickFromRef.current = pickFrom;
  const [exportOpen, setExportOpen] = useState(false);
  const [readyExport, setReadyExport] = useState<{
    filename: string;
    blob: Blob;
    savedMessage: string | null;
    shareError: string | null;
  } | null>(null);
  const [pickSheet, setPickSheet] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const projectRef = useRef<ProjectFile | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef<TreeLayout | null>(null);
  const camRef = useRef({ x: 16, y: 16, scale: 1 });
  const userMoved = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pan = useRef<{ id: number; x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const pinch = useRef<{ dist: number; scale: number } | null>(null);
  const longTimer = useRef<number | null>(null);
  const singleTimer = useRef<number | null>(null);
  const suppressTap = useRef(false);
  const lastTap = useRef<{ id: string; time: number } | null>(null);
  const pickTargetRef = useRef<string | null>(null);

  const layout = useMemo(() => (project ? layoutTree(project) : null), [project]);
  layoutRef.current = layout;
  projectRef.current = project;

  const urls = useMediaUrls(media);
  const totalBytes = media.reduce((sum, record) => sum + record.blob.size, 0);

  useEffect(() => {
    let cancel = false;
    setReady(false);
    void (async () => {
      try {
        const store = await getStore();
        const loaded = await store.load(projectId);
        if (cancel) return;
        if (!loaded) {
          setMissing(true);
          return;
        }
        setProject(loaded.project);
        setMedia(loaded.media);
        setReady(true);
        if (startInViewer) setViewerId(loaded.project.rootId);
        const pending = Object.values(loaded.project.squares).find((square) => square.media && !square.branchesChosen);
        if (pending) setCountDialog({ squareId: pending.id, mode: "first" });
      } catch (error) {
        if (!cancel) setBanner(error instanceof Error ? error.message : "Could not open this file.");
      }
    })();
    return () => {
      cancel = true;
    };
  }, [projectId, startInViewer]);

  useEffect(() => {
    if (!ready || !project) return;
    const handle = window.setTimeout(() => {
      void persist(project);
    }, 400);
    return () => window.clearTimeout(handle);
  }, [project, ready]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAt(event.clientX, event.clientY, event.deltaY < 0 ? 1.08 : 0.92);
      userMoved.current = true;
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [project]);

  useLayoutEffect(() => {
    if (!ready) return;
    if (!userMoved.current) fit();
  }, [ready, project?.id, layout?.width, layout?.height, pickFrom]);

  useEffect(() => {
    const input = fileRef.current;
    if (!input) return;
    const onCancel = () => {
      setPickSheet(false);
      pickTargetRef.current = null;
    };
    input.addEventListener("cancel", onCancel);
    return () => input.removeEventListener("cancel", onCancel);
  }, [ready]);

  async function persist(next: ProjectFile) {
    setSaveState("saving");
    try {
      const store = await getStore();
      await store.saveProject(next);
      if (projectRef.current?.updatedAt === next.updatedAt) setSaveState("saved");
    } catch (error) {
      setSaveState("error");
      setBanner(error instanceof Error ? error.message : "Could not save.");
    }
  }

  async function saveNow() {
    const current = projectRef.current;
    if (!current) return;
    await persist(current);
    setSaveState("saved");
  }

  function applyCam() {
    const world = worldRef.current;
    if (!world) return;
    const { x, y, scale } = camRef.current;
    world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }

  function fit() {
    const canvas = canvasRef.current;
    const current = layoutRef.current;
    if (!canvas || !current) return;
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(1.15, (rect.width - 16) / current.width, (rect.height - 16) / current.height);
    const safe = Math.max(0.28, Math.min(1.15, scale));
    camRef.current = {
      scale: safe,
      x: (rect.width - current.width * safe) / 2,
      y: current.height * safe < rect.height ? Math.max(12, (rect.height - current.height * safe) / 2) : 12,
    };
    applyCam();
  }

  function zoomAt(clientX: number, clientY: number, factor: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cam = camRef.current;
    const next = clamp(cam.scale * factor, 0.28, 2.6);
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const worldX = (localX - cam.x) / cam.scale;
    const worldY = (localY - cam.y) / cam.scale;
    camRef.current = { scale: next, x: localX - worldX * next, y: localY - worldY * next };
    applyCam();
  }

  function hitTest(clientX: number, clientY: number): string | null {
    const canvas = canvasRef.current;
    const current = layoutRef.current;
    if (!canvas || !current) return null;
    const rect = canvas.getBoundingClientRect();
    const cam = camRef.current;
    const x = (clientX - rect.left - cam.x) / cam.scale;
    const y = (clientY - rect.top - cam.y) / cam.scale;
    for (let index = current.boxes.length - 1; index >= 0; index -= 1) {
      const box = current.boxes[index];
      if (x >= box.x && x <= box.x + NODE_W && y >= box.y && y <= box.y + NODE_H) return box.id;
    }
    return null;
  }

  function clearGestureTimers() {
    if (longTimer.current != null) window.clearTimeout(longTimer.current);
    longTimer.current = null;
  }

  function chooseTarget(squareId: string) {
    const sourceId = pickFromRef.current;
    const current = projectRef.current;
    if (!sourceId || !current) return;
    const result = addLink(current, sourceId, squareId);
    if (result.error) {
      setBanner(result.error);
      return;
    }
    projectRef.current = result.project;
    setProject(result.project);
    setPickFrom(null);
    setBanner(null);
  }

  function registerTap(squareId: string) {
    if (pickFromRef.current) {
      chooseTarget(squareId);
      return;
    }
    const now = performance.now();
    const previous = lastTap.current;
    if (previous && previous.id === squareId && now - previous.time < 320) {
      if (singleTimer.current != null) window.clearTimeout(singleTimer.current);
      lastTap.current = null;
      setMenuId(null);
      setViewerId(squareId);
      return;
    }
    lastTap.current = { id: squareId, time: now };
    if (singleTimer.current != null) window.clearTimeout(singleTimer.current);
    singleTimer.current = window.setTimeout(() => {
      lastTap.current = null;
      beginPick(squareId);
    }, 320);
  }

  function beginPick(squareId: string) {
    setMenuId(null);
    pickTargetRef.current = squareId;
    const input = fileRef.current;
    if (!input) return;
    input.value = "";
    input.click();
    window.setTimeout(() => {
      if (pickTargetRef.current === squareId && document.hasFocus()) setPickSheet(true);
    }, 450);
  }

  async function onFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    const squareId = pickTargetRef.current;
    event.target.value = "";
    setPickSheet(false);
    pickTargetRef.current = null;
    if (!file || !squareId || !projectRef.current) return;
    const mime = normalizeMime(file.type, file.name);
    if (!acceptedMedia(mime, file.name)) {
      setBanner("Choose a photo, GIF, or video.");
      return;
    }
    const current = projectRef.current;
    const previousId = current.squares[squareId]?.media?.id ?? null;
    const record: MediaRecord = {
      id: crypto.randomUUID(),
      projectId: current.id,
      blob: file,
      mime,
      name: file.name || "media",
    };
    try {
      const store = await getStore();
      await store.saveMedia(record);
      if (previousId) await store.deleteMedia([previousId]);
      setMedia((prev) => [...prev.filter((item) => item.id !== previousId), record]);
      const assigned = assignMedia(current, squareId, { id: record.id, mime, name: record.name });
      setProject(assigned.project);
      if (file.size > 40 * 1024 * 1024) {
        setBanner(`Saved a ${formatBytes(file.size)} video. Exporting a file this large can be slow.`);
      }
      if (assigned.ask) setCountDialog({ squareId, mode: "first" });
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "Could not keep that file.");
    }
  }

  function rememberName(squareId: string, raw: string) {
    const current = projectRef.current;
    if (!current) return;
    const next = setSquareLabel(current, squareId, raw);
    projectRef.current = next;
    setProject(next);
  }

  function requestCount(squareId: string, raw: string) {
    const current = projectRef.current;
    if (!current) return;
    let count: number;
    try {
      if (!/^\d+$/.test(raw.trim())) throw new Error("Enter a whole number, or 0 for none.");
      count = Number(raw.trim());
      const plan = removalPlan(current, squareId, count);
      if (plan.mediaCount > 0) {
        setCountDialog(null);
        setConfirm({ squareId, count, squares: plan.removeIds.length, mediaCount: plan.mediaCount });
        return;
      }
      void commitCount(squareId, count);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "Could not change the branches.");
    }
  }

  async function commitCount(squareId: string, count: number) {
    const current = projectRef.current;
    if (!current) return;
    try {
      const result = applyBranchCount(current, squareId, count);
      if (result.removedMediaIds.length) {
        const store = await getStore();
        await store.deleteMedia(result.removedMediaIds);
        setMedia((prev) => prev.filter((item) => !result.removedMediaIds.includes(item.id)));
      }
      setProject(result.project);
      setCountDialog(null);
      setConfirm(null);
      userMoved.current = false;
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "Could not change the branches.");
    }
  }

  async function exportHtml() {
    if (!project) return;
    setBusy("Preparing HTML…");
    try {
      const src = new Map<string, string>();
      for (const record of media) src.set(record.id, await blobToDataUrl(record.blob));
      const html = buildViewerHtml({
        title: project.name,
        rootId: project.rootId,
        squares: toViewerSquares(project, (id) => src.get(id) ?? null),
      });
      const blob = new Blob([html], { type: "text/html" });
      setReadyExport({ filename: `${fileSlug(project.name)}.html`, blob, savedMessage: null, shareError: null });
      setExportOpen(false);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "Could not export HTML.");
    } finally {
      setBusy(null);
    }
  }

  async function exportApk() {
    if (!project) return;
    if (totalBytes > APK_MAX_BYTES) {
      setBanner(`This file is ${formatBytes(totalBytes)}. APK export stops at ${formatBytes(APK_MAX_BYTES)}.`);
      return;
    }
    setBusy("Building APK…");
    try {
      const files: { path: string; blob: Blob }[] = [];
      const html = buildViewerHtml({
        title: project.name,
        rootId: project.rootId,
        squares: toViewerSquares(project, (id) => {
          const record = media.find((item) => item.id === id);
          if (!record) return null;
          const assetPath = `media/${record.id}.${extensionFor(record.mime, record.name)}`;
          files.push({ path: assetPath, blob: record.blob });
          return assetPath;
        }),
      });
      const blob = await requestApk({ label: project.name, appId: project.id, html, files });
      const apk = new Blob([blob], { type: "application/vnd.android.package-archive" });
      setReadyExport({ filename: `${fileSlug(project.name)}.apk`, blob: apk, savedMessage: null, shareError: null });
      setExportOpen(false);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "Could not export the APK.");
    } finally {
      setBusy(null);
    }
  }

  async function shareReady() {
    if (!readyExport) return;
    const plan = sharePlanFor(readyExport.filename, readyExport.blob);
    try {
      await navigator.share({ files: [plan.file], title: plan.file.name });
      setReadyExport((current) => (current ? { ...current, shareError: null } : current));
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setReadyExport((current) =>
        current
          ? { ...current, shareError: "Sharing was blocked. Download the file, then add it to Drive from the Files app." }
          : current,
      );
    }
  }

  function downloadReady() {
    if (!readyExport) return;
    downloadToPhone(readyExport.blob, readyExport.filename);
    const filename = readyExport.filename;
    setReadyExport((current) => (current ? { ...current, savedMessage: downloadsMessage(filename) } : current));
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    clearGestureTimers();
    if (pointers.current.size >= 2) {
      const points = [...pointers.current.values()];
      pinch.current = {
        dist: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) || 1,
        scale: camRef.current.scale,
      };
      pan.current = null;
      return;
    }
    pan.current = { id: event.pointerId, x: event.clientX, y: event.clientY, ox: event.clientX, oy: event.clientY, moved: false };
    const hit = hitTest(event.clientX, event.clientY);
    if (hit && !pickFromRef.current) {
      longTimer.current = window.setTimeout(() => {
        suppressTap.current = true;
        pan.current = null;
        setMenuId(hit);
        navigator.vibrate?.(12);
      }, 560);
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2 && pinch.current) {
      clearGestureTimers();
      const points = [...pointers.current.values()];
      const dist = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) || 1;
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const midX = (points[0].x + points[1].x) / 2;
      const midY = (points[0].y + points[1].y) / 2;
      const cam = camRef.current;
      const next = clamp(pinch.current.scale * (dist / pinch.current.dist), 0.28, 2.6);
      const worldX = (midX - rect.left - cam.x) / cam.scale;
      const worldY = (midY - rect.top - cam.y) / cam.scale;
      camRef.current = { scale: next, x: midX - rect.left - worldX * next, y: midY - rect.top - worldY * next };
      applyCam();
      userMoved.current = true;
      return;
    }
    const gesture = pan.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.moved && Math.hypot(event.clientX - gesture.ox, event.clientY - gesture.oy) > 12) {
      gesture.moved = true;
      clearGestureTimers();
    }
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    if (gesture.moved) {
      camRef.current = { ...camRef.current, x: camRef.current.x + dx, y: camRef.current.y + dy };
      applyCam();
    }
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    clearGestureTimers();
    const gesture = pan.current;
    if (gesture?.id === event.pointerId) pan.current = null;
    if (suppressTap.current) {
      suppressTap.current = false;
      return;
    }
    if (!gesture || gesture.id !== event.pointerId) return;
    if (gesture.moved) {
      userMoved.current = true;
      return;
    }
    const hit = hitTest(event.clientX, event.clientY);
    if (hit) registerTap(hit);
  }

  if (missing) {
    return (
      <div className="editor">
        <p className="empty-copy">That file is gone.</p>
        <button className="btn primary" type="button" onClick={onBack}>
          All files
        </button>
      </div>
    );
  }

  if (!project || !layout) {
    return (
      <div className="editor">
        <p className="empty-copy">Opening…</p>
      </div>
    );
  }

  const sharePlan = readyExport ? sharePlanFor(readyExport.filename, readyExport.blob) : null;
  const shareOffered = sharePlan ? canOfferShare(sharePlan.file) : false;
  const menuSquare = menuId ? project.squares[menuId] : null;
  const namingSquare = namingId ? project.squares[namingId] : null;
  const countSquare = countDialog ? project.squares[countDialog.squareId] : null;
  const warning = exportWarning(totalBytes);

  return (
    <div className="editor">
      <header className="bar">
        <div className="bar-row">
          <button className="icon-btn" type="button" aria-label="All files" onClick={() => void saveNow().finally(onBack)}>
            ←
          </button>
          <h1 className="project-title" data-testid="project-title">
            {project.name}
          </h1>
        </div>
        <div className="bar-row">
          <button className="btn-inline" type="button" data-testid="save-file" onClick={() => void saveNow()}>
            Save
          </button>
          <span className="save-state" data-testid="save-state">
            {saveState === "saving" ? "Saving…" : saveState === "error" ? "Not saved" : "Saved"}
          </span>
          <button className="btn-inline primary" type="button" data-testid="export-open" onClick={() => setExportOpen(true)}>
            Export
          </button>
        </div>
      </header>
      {banner && (
        <div className="banner" role="alert">
          <p>{banner}</p>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss">
            Close
          </button>
        </div>
      )}
      {pickFrom && project.squares[pickFrom] && (
        <div className="pick-banner" data-testid="pick-banner">
          <p>Tap the box to connect to (from {squareHeading(project.squares[pickFrom])})</p>
          <button type="button" data-testid="pick-cancel" onClick={() => setPickFrom(null)}>
            Cancel
          </button>
        </div>
      )}
      <div
        className="canvas"
        ref={canvasRef}
        data-testid="canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(event) => event.preventDefault()}
      >
        <div
          className="world"
          ref={worldRef}
          style={{ width: layout.width, height: layout.height, transform: `translate(${camRef.current.x}px, ${camRef.current.y}px) scale(${camRef.current.scale})` }}
        >
          <svg className="edges" width={layout.width} height={layout.height} aria-hidden="true">
            {layout.edges.map((edge) => (
              <path
                key={`${edge.x1}-${edge.y1}-${edge.x2}-${edge.y2}`}
                d={`M ${edge.x1} ${edge.y1} V ${edge.midY} H ${edge.x2} V ${edge.y2}`}
              />
            ))}
            {layout.links.map((link, index) => (
              <path
                key={`link-${index}-${link.x1}-${link.y2}`}
                className="cross-link"
                d={`M ${link.x1} ${link.y1} Q ${link.cx} ${link.cy} ${link.x2} ${link.y2}`}
              />
            ))}
          </svg>
          {layout.boxes.map((box) => {
            const square = project.squares[box.id];
            if (!square) return null;
            const designation = branchDesignation(project, square.id);
            const url = square.media ? urls[square.media.id] : null;
            const video = square.media ? isVideoMime(square.media.mime, square.media.name) : false;
            return (
              <div
                key={square.id}
                className={`square${url ? " is-filled" : ""}${menuId === square.id ? " is-active" : ""}${pickFrom === square.id ? " is-source" : ""}`}
                style={{ left: box.x, top: box.y, width: NODE_W, height: NODE_H }}
                data-testid="square"
                data-square-number={square.number}
              >
                {designation && <div className="cap">{designation}</div>}
                <div className="body">
                  {url && video ? <video src={url} muted playsInline preload="metadata" /> : null}
                  {url && !video ? <img src={url} alt="" /> : null}
                  {url && video ? <span className="play" aria-hidden="true" /> : null}
                  {!url && (
                    <span className="add">
                      <span className="plus" />
                      Tap to add
                    </span>
                  )}
                </div>
                <div className="foot">
                  <div className="foot-title">{square.label || squareTitle(square.number)}</div>
                  {square.label ? <div className="foot-meta">{squareTitle(square.number)}</div> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <footer className="dock">
        <div className="zoom">
          <button type="button" aria-label="Zoom out" onClick={() => zoomAtCenter(0.85)}>
            −
          </button>
          <button
            type="button"
            aria-label="Fit tree"
            onClick={() => {
              userMoved.current = false;
              fit();
            }}
          >
            Fit
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => zoomAtCenter(1.18)}>
            +
          </button>
        </div>
        <p>Tap to add or replace. Double-tap to open. Hold to name a square or change branches.</p>
      </footer>
      <input
        id="media-input"
        ref={fileRef}
        className="sr-only"
        type="file"
        accept="image/*,video/*"
        data-testid="media-input"
        onChange={(event) => void onFile(event)}
      />
      {menuSquare && (
        <Sheet title={squareHeading(menuSquare)} onClose={() => setMenuId(null)}>
          {branchDesignation(project, menuSquare.id) && <p>{branchDesignation(project, menuSquare.id)}</p>}
          <button className="btn primary" type="button" onClick={() => beginPick(menuSquare.id)}>
            {menuSquare.media ? "Replace photo or video" : "Choose photo, GIF, or video"}
          </button>
          <button
            className="btn ghost"
            type="button"
            data-testid="menu-name"
            onClick={() => {
              setMenuId(null);
              setNamingId(menuSquare.id);
            }}
          >
            Name this square
          </button>
          <button
            className="btn ghost"
            type="button"
            data-testid="menu-fullscreen"
            onClick={() => {
              setMenuId(null);
              setViewerId(menuSquare.id);
            }}
          >
            Open full screen
          </button>
          <button
            className="btn ghost"
            type="button"
            data-testid="menu-branches"
            onClick={() => {
              setMenuId(null);
              setCountDialog({ squareId: menuSquare.id, mode: "edit" });
            }}
          >
            Change branches
          </button>
        </Sheet>
      )}
      {namingSquare && (
        <NameSheet
          initial={namingSquare.label}
          onSave={(value) => {
            rememberName(namingSquare.id, value);
            setNamingId(null);
          }}
          onClose={() => setNamingId(null)}
        />
      )}
      {countSquare && countDialog && (
        <CountSheet
          mode={countDialog.mode}
          square={countSquare}
          onSubmit={(value, label) => {
            if (countDialog.mode === "first") rememberName(countSquare.id, label);
            requestCount(countSquare.id, value);
          }}
          onZero={(label) => {
            if (countDialog.mode === "first") rememberName(countSquare.id, label);
            requestCount(countSquare.id, "0");
          }}
          onClose={countDialog.mode === "edit" ? () => setCountDialog(null) : undefined}
        />
      )}
      {confirm && (
        <Sheet title="Remove branches?" onClose={() => setConfirm(null)}>
          <p>
            This removes {confirm.squares} {confirm.squares === 1 ? "square" : "squares"}, and {confirm.mediaCount} of{" "}
            {confirm.mediaCount === 1 ? "them has" : "them have"} a photo or video. Everything that grows from those
            branches goes with them.
          </p>
          <button className="btn danger" type="button" onClick={() => void commitCount(confirm.squareId, confirm.count)}>
            Remove
          </button>
          <button className="btn ghost" type="button" onClick={() => setConfirm(null)}>
            Keep
          </button>
        </Sheet>
      )}
      {pickSheet && (
        <Sheet
          title="Choose from your gallery"
          onClose={() => {
            setPickSheet(false);
            pickTargetRef.current = null;
          }}
        >
          <p>Photos, GIFs, and videos from this phone.</p>
          <label className="btn primary" htmlFor="media-input">
            Open gallery
          </label>
        </Sheet>
      )}
      {exportOpen && (
        <Sheet title="Export" onClose={() => !busy && setExportOpen(false)}>
          <p>The export only shows squares full screen, starting at Square 1. Nothing in it can be edited.</p>
          {warning && <p className="warn">{warning}</p>}
          <button className="btn primary" type="button" data-testid="export-html" disabled={Boolean(busy)} onClick={() => void exportHtml()}>
            Export HTML
          </button>
          <button className="btn ghost" type="button" data-testid="export-apk" disabled={Boolean(busy)} onClick={() => void exportApk()}>
            Export Android APK
          </button>
          <p className="note">After it is ready, you choose Google Drive or this phone. Nothing is saved until you pick one.</p>
          <p className="note">
            The APK is self-signed, so Android will ask you to allow installing from unknown sources. Installing again
            replaces the previous app for this file. If this website is redeployed, uninstall the old app before
            installing a new export.
          </p>
          {busy && <p className="save-state">{busy}</p>}
        </Sheet>
      )}
      {readyExport && sharePlan && (
        <Sheet title="Save this file" onClose={() => setReadyExport(null)}>
          <p className="file-name" data-testid="export-filename">
            {readyExport.filename}
          </p>
          <p className="file-meta">{formatBytes(readyExport.blob.size)}</p>
          {shareOffered ? (
            <>
              <button className="btn primary" type="button" data-testid="share-export" onClick={() => void shareReady()}>
                Save to Drive / Share…
              </button>
              {sharePlan.note && <p className="note">{sharePlan.note}</p>}
            </>
          ) : (
            <p className="note">{unsupportedShareMessage()}</p>
          )}
          <button className="btn ghost" type="button" data-testid="download-export" onClick={downloadReady}>
            Download to phone
          </button>
          {readyExport.savedMessage && (
            <p className="saved-where" data-testid="download-saved">
              {readyExport.savedMessage}
            </p>
          )}
          {readyExport.shareError && <p className="warn">{readyExport.shareError}</p>}
        </Sheet>
      )}
      {viewerId && (
        <ViewerOverlay
          project={project}
          startId={viewerId}
          urls={urls}
          onClose={() => setViewerId(null)}
          onConnect={(sourceId) => {
            setViewerId(null);
            setPickFrom(sourceId);
            userMoved.current = false;
          }}
          onRemoveLink={(fromId, toId) => {
            const current = projectRef.current;
            if (!current) return;
            const next = removeLink(current, fromId, toId);
            projectRef.current = next;
            setProject(next);
          }}
        />
      )}
    </div>
  );

  function zoomAtCenter(factor: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
    userMoved.current = true;
  }
}

function CountSheet({
  mode,
  square,
  onSubmit,
  onZero,
  onClose,
}: {
  mode: "first" | "edit";
  square: ProjectFile["squares"][string];
  onSubmit: (value: string, label: string) => void;
  onZero: (label: string) => void;
  onClose?: () => void;
}) {
  const [value, setValue] = useState(mode === "edit" ? String(square.childIds.length) : "");
  const [label, setLabel] = useState("");
  const title = mode === "first" ? "How many squares should connect to this one?" : "Change branches";
  return (
    <Sheet title={title} onClose={onClose}>
      <p>
        {squareTitle(square.number)}
        {mode === "edit" ? ". Lowering the number drops the last branches." : ". Enter 0 if nothing should branch from here. You can change this later by holding the square."}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(value, label);
        }}
      >
        <label className="field" htmlFor="branch-count">
          Number of squares
        </label>
        <input
          id="branch-count"
          data-testid="branch-count-input"
          inputMode="numeric"
          pattern="[0-9]*"
          value={value}
          onChange={(event) => setValue(event.target.value.replace(/[^\d]/g, "").slice(0, 2))}
          autoFocus
        />
        {mode === "first" && (
          <>
            <label className="field" htmlFor="prompt-square-name">
              Name (optional)
            </label>
            <input
              id="prompt-square-name"
              className="name-input"
              data-testid="prompt-square-name"
              value={label}
              maxLength={40}
              placeholder="Skip if you want"
              onChange={(event) => setLabel(event.target.value)}
            />
          </>
        )}
        <button className="btn primary" type="submit" data-testid="branch-count-submit" disabled={!/^\d+$/.test(value)}>
          {mode === "first" ? "Create" : "Update"}
        </button>
      </form>
      {mode === "first" && (
        <button className="btn ghost" type="button" data-testid="no-branches" onClick={() => onZero(label)}>
          No branches
        </button>
      )}
    </Sheet>
  );
}

function NameSheet({
  initial,
  onSave,
  onClose,
}: {
  initial: string;
  onSave: (value: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <Sheet title="Name this square" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave(value);
        }}
      >
        <label className="field" htmlFor="square-name">
          Name
        </label>
        <input
          id="square-name"
          className="name-input"
          data-testid="square-name-input"
          value={value}
          maxLength={40}
          placeholder="Leave blank to clear"
          autoFocus
          onChange={(event) => setValue(event.target.value)}
        />
        <button className="btn primary" type="submit" data-testid="save-square-name">
          Save name
        </button>
      </form>
      {initial && (
        <button className="btn ghost" type="button" data-testid="clear-square-name" onClick={() => onSave("")}>
          Clear name
        </button>
      )}
    </Sheet>
  );
}

function useMediaUrls(records: MediaRecord[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const record of records) next[record.id] = URL.createObjectURL(record.blob);
    setUrls(next);
    return () => {
      for (const url of Object.values(next)) URL.revokeObjectURL(url);
    };
  }, [records]);
  return urls;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
