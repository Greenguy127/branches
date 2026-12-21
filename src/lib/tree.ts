import { MAX_BRANCHES, SQUARE_LABEL_MAX, type ImageCredit, type MediaRef, type ProjectFile, type Square } from "./types";

export function uid(): string {
  return crypto.randomUUID();
}

export function cleanName(name: string): string {
  const trimmed = name.replace(/\s+/g, " ").trim().slice(0, 60);
  return trimmed || "Untitled";
}

export function squareTitle(number: number): string {
  return `Square ${number}`;
}

export function cleanSquareLabel(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, SQUARE_LABEL_MAX);
}

export function setSquareLabel(project: ProjectFile, squareId: string, raw: string, now = Date.now()): ProjectFile {
  const next = structuredClone(project);
  const square = mustSquare(next, squareId);
  square.label = cleanSquareLabel(raw);
  next.updatedAt = now;
  return next;
}

export function squareHeading(square: Square): string {
  return square.label || squareTitle(square.number);
}

export function viewerTitle(project: ProjectFile, squareId: string): { title: string; detail: string | null } {
  const square = mustSquare(project, squareId);
  const designation = branchDesignation(project, squareId);
  const numbered = squareTitle(square.number);
  if (!square.label) return { title: designation ? `${designation} · ${numbered}` : numbered, detail: null };
  return { title: square.label, detail: designation ? `${designation} · ${numbered}` : numbered };
}

export interface BranchLinkParts {
  label: string;
  detail: string | null;
}

export function branchLinkParts(project: ProjectFile, squareId: string): BranchLinkParts {
  const square = mustSquare(project, squareId);
  const designation = branchDesignation(project, squareId);
  if (!square.label) return { label: branchLinkLabel(project, squareId), detail: null };
  return { label: square.label, detail: designation };
}

export function createProject(name: string, now = Date.now()): ProjectFile {
  const id = uid();
  const rootId = uid();
  const root: Square = {
    id: rootId,
    number: 1,
    parentId: null,
    branchIndex: null,
    media: null,
    label: "",
    branchesChosen: false,
    childIds: [],
    linkIds: [],
  };
  return {
    version: 1,
    id,
    name: cleanName(name),
    createdAt: now,
    updatedAt: now,
    nextNumber: 2,
    rootId,
    squares: { [rootId]: root },
  };
}

export function renameProject(project: ProjectFile, name: string, now = Date.now()): ProjectFile {
  const next = structuredClone(project);
  next.name = cleanName(name);
  next.updatedAt = now;
  return next;
}

export function branchDesignation(project: ProjectFile, squareId: string): string | null {
  const square = mustSquare(project, squareId);
  if (!square.parentId || square.branchIndex == null) return null;
  const parent = mustSquare(project, square.parentId);
  if (project.lostWorld) return `Branch ${square.branchIndex}`;
  return `Branch ${square.branchIndex} of ${parent.childIds.length}`;
}

export function branchLinkLabel(project: ProjectFile, squareId: string): string {
  const square = mustSquare(project, squareId);
  const designation = branchDesignation(project, squareId);
  const title = squareTitle(square.number);
  return designation ? `${designation} · ${title}` : title;
}

export function assignMedia(
  project: ProjectFile,
  squareId: string,
  media: MediaRef,
  now = Date.now(),
): { project: ProjectFile; ask: boolean } {
  const next = structuredClone(project);
  const square = mustSquare(next, squareId);
  const ask = !square.branchesChosen && square.media == null;
  square.media = { id: media.id, mime: media.mime, name: media.name };
  next.updatedAt = now;
  return { project: next, ask };
}

export function collectSubtree(project: ProjectFile, id: string, seen = new Set<string>()): string[] {
  if (seen.has(id)) throw new Error("This file has a loop and cannot be edited.");
  seen.add(id);
  const square = mustSquare(project, id);
  const ids = [id];
  for (const childId of square.childIds) ids.push(...collectSubtree(project, childId, seen));
  return ids;
}

export function removalPlan(
  project: ProjectFile,
  squareId: string,
  count: number,
): { removeIds: string[]; mediaCount: number } {
  assertCount(count);
  const square = mustSquare(project, squareId);
  if (count >= square.childIds.length) return { removeIds: [], mediaCount: 0 };
  const removeIds = square.childIds.slice(count).flatMap((id) => collectSubtree(project, id));
  const mediaCount = removeIds.filter((id) => project.squares[id]?.media).length;
  return { removeIds, mediaCount };
}

export interface ApplyResult {
  project: ProjectFile;
  removedMediaIds: string[];
}

export function applyBranchCount(
  project: ProjectFile,
  squareId: string,
  count: number,
  now = Date.now(),
): ApplyResult {
  assertCount(count);
  const next = structuredClone(project);
  const square = mustSquare(next, squareId);
  const removedMediaIds: string[] = [];
  if (count < square.childIds.length) {
    const removeIds = square.childIds.slice(count).flatMap((id) => collectSubtree(next, id));
    for (const id of removeIds) {
      const mediaId = next.squares[id]?.media?.id;
      if (mediaId) removedMediaIds.push(mediaId);
      delete next.squares[id];
    }
    square.childIds = square.childIds.slice(0, count);
  }
  while (square.childIds.length < count) {
    const id = uid();
    const branchIndex = square.childIds.length + 1;
    next.squares[id] = {
      id,
      number: next.nextNumber++,
      parentId: squareId,
      branchIndex,
      media: null,
      label: "",
      branchesChosen: false,
      childIds: [],
      linkIds: [],
    };
    square.childIds.push(id);
  }
  square.childIds.forEach((id, index) => {
    const child = mustSquare(next, id);
    child.branchIndex = index + 1;
    child.parentId = squareId;
  });
  square.branchesChosen = true;
  pruneLinks(next);
  next.updatedAt = now;
  return { project: next, removedMediaIds };
}

export function addLink(
  project: ProjectFile,
  fromId: string,
  toId: string,
  now = Date.now(),
): { project: ProjectFile; error: string | null } {
  if (fromId === toId) return { project, error: "Pick a different box." };
  const from = project.squares[fromId];
  const to = project.squares[toId];
  if (!from || !to) return { project, error: "That box is gone." };
  if (from.childIds.includes(toId) || from.linkIds.includes(toId)) {
    return { project, error: "Those boxes are already connected." };
  }
  const next = structuredClone(project);
  next.squares[fromId].linkIds.push(toId);
  next.updatedAt = now;
  return { project: next, error: null };
}

export function removeLink(project: ProjectFile, fromId: string, toId: string, now = Date.now()): ProjectFile {
  const next = structuredClone(project);
  const from = mustSquare(next, fromId);
  from.linkIds = from.linkIds.filter((id) => id !== toId);
  next.updatedAt = now;
  return next;
}

export function customLinkParts(project: ProjectFile, squareId: string): BranchLinkParts {
  const square = mustSquare(project, squareId);
  return { label: squareHeading(square), detail: "Link" };
}

function pruneLinks(project: ProjectFile): void {
  const ids = new Set(Object.keys(project.squares));
  for (const square of Object.values(project.squares)) {
    const kept: string[] = [];
    for (const id of square.linkIds) {
      if (id === square.id || !ids.has(id) || kept.includes(id)) continue;
      kept.push(id);
    }
    square.linkIds = kept;
  }
}

export function serializeProject(project: ProjectFile): string {
  return JSON.stringify(project);
}

export function parseProject(input: string | unknown): ProjectFile {
  const raw = typeof input === "string" ? JSON.parse(input) : input;
  if (!raw || typeof raw !== "object") throw new Error("This file could not be read.");
  const data = raw as Partial<ProjectFile>;
  if (data.version !== 1) throw new Error("This file is from a newer Branches.");
  if (typeof data.id !== "string" || typeof data.rootId !== "string") {
    throw new Error("This file could not be read.");
  }
  if (!data.squares || typeof data.squares !== "object") throw new Error("This file could not be read.");
  const squares: Record<string, Square> = {};
  for (const [id, value] of Object.entries(data.squares)) {
    squares[id] = normalizeSquare(id, value);
  }
  const project: ProjectFile = {
    version: 1,
    id: data.id,
    name: cleanName(typeof data.name === "string" ? data.name : "Untitled"),
    createdAt: numberOr(data.createdAt, Date.now()),
    updatedAt: numberOr(data.updatedAt, Date.now()),
    nextNumber: numberOr(data.nextNumber, 2),
    rootId: data.rootId,
    squares,
  };
  if (data.lostWorld === true) project.lostWorld = true;
  const root = project.squares[project.rootId];
  if (!root) throw new Error("This file has no starting square.");
  if (root.parentId !== null) throw new Error("This file could not be read.");
  root.branchIndex = null;
  const seen = new Set<string>();
  const walk = (id: string, parentId: string | null) => {
    if (seen.has(id)) throw new Error("This file has a loop and cannot be read.");
    seen.add(id);
    const square = project.squares[id];
    if (!square) throw new Error("This file could not be read.");
    if (square.parentId !== parentId) throw new Error("This file could not be read.");
    square.childIds.forEach((childId, index) => {
      const child = project.squares[childId];
      if (!child) throw new Error("This file could not be read.");
      child.parentId = id;
      child.branchIndex = index + 1;
      walk(childId, id);
    });
  };
  walk(project.rootId, null);
  if (seen.size !== Object.keys(project.squares).length) {
    throw new Error("This file could not be read.");
  }
  const maxNumber = Math.max(...Object.values(project.squares).map((square) => square.number));
  if (project.nextNumber <= maxNumber) project.nextNumber = maxNumber + 1;
  pruneLinks(project);
  return project;
}

function normalizeSquare(id: string, value: unknown): Square {
  if (!value || typeof value !== "object") throw new Error("This file could not be read.");
  const square = value as Partial<Square>;
  if (typeof square.number !== "number" || !Number.isInteger(square.number) || square.number < 1) {
    throw new Error("This file could not be read.");
  }
  const childIds = Array.isArray(square.childIds) ? square.childIds.map(String) : null;
  if (!childIds) throw new Error("This file could not be read.");
  let media: MediaRef | null = null;
  if (square.media) {
    const ref = square.media as Partial<MediaRef>;
    if (typeof ref.id !== "string" || typeof ref.mime !== "string" || typeof ref.name !== "string") {
      throw new Error("This file could not be read.");
    }
    media = { id: ref.id, mime: ref.mime, name: ref.name };
  }
  return {
    id,
    number: square.number,
    parentId: typeof square.parentId === "string" ? square.parentId : null,
    branchIndex: typeof square.branchIndex === "number" ? square.branchIndex : null,
    media,
    label: typeof square.label === "string" ? cleanSquareLabel(square.label) : "",
    branchesChosen: Boolean(square.branchesChosen),
    childIds,
    linkIds: Array.isArray(square.linkIds) ? square.linkIds.map(String) : [],
    credit: readCredit(square.credit),
  };
}

function readCredit(value: unknown): Square["credit"] {
  if (!value || typeof value !== "object") return undefined;
  const credit = value as Partial<ImageCredit>;
  if (
    typeof credit.title !== "string" ||
    typeof credit.creator !== "string" ||
    typeof credit.license !== "string" ||
    typeof credit.sourceUrl !== "string"
  ) {
    return undefined;
  }
  return {
    title: credit.title.slice(0, 180),
    creator: credit.creator.slice(0, 120),
    license: credit.license.slice(0, 40),
    sourceUrl: credit.sourceUrl.slice(0, 400),
  };
}

function mustSquare(project: ProjectFile, id: string): Square {
  const square = project.squares[id];
  if (!square) throw new Error("That square is not in this file.");
  return square;
}

function assertCount(count: number): void {
  if (!Number.isInteger(count) || count < 0) {
    throw new Error("Enter a whole number, or 0 for none.");
  }
  if (count > MAX_BRANCHES) {
    throw new Error(`You can connect up to ${MAX_BRANCHES} squares.`);
  }
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
