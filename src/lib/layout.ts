import type { ProjectFile } from "./types";

export const NODE_W = 156;
export const NODE_H = 188;
export const GAP_X = 32;
export const GAP_Y = 78;
export const PAD = 28;

export interface LayoutBox {
  id: string;
  x: number;
  y: number;
}

export interface LayoutEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  midY: number;
}

export interface LayoutLink {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
}

export interface TreeLayout {
  boxes: LayoutBox[];
  edges: LayoutEdge[];
  links: LayoutLink[];
  width: number;
  height: number;
}

export function layoutTree(project: ProjectFile): TreeLayout {
  const widths = new Map<string, number>();

  const measure = (id: string): number => {
    const kids = project.squares[id]?.childIds ?? [];
    if (kids.length === 0) {
      widths.set(id, NODE_W);
      return NODE_W;
    }
    let sum = 0;
    for (const kid of kids) sum += measure(kid);
    sum += GAP_X * (kids.length - 1);
    const width = Math.max(NODE_W, sum);
    widths.set(id, width);
    return width;
  };
  measure(project.rootId);

  const boxes: LayoutBox[] = [];
  const edges: LayoutEdge[] = [];

  const place = (id: string, left: number, depth: number) => {
    const slot = widths.get(id) ?? NODE_W;
    const x = left + (slot - NODE_W) / 2;
    const y = PAD + depth * (NODE_H + GAP_Y);
    boxes.push({ id, x, y });
    const kids = project.squares[id]?.childIds ?? [];
    if (kids.length === 0) return;
    let kidsWidth = 0;
    for (const kid of kids) kidsWidth += widths.get(kid) ?? NODE_W;
    kidsWidth += GAP_X * (kids.length - 1);
    let cursor = left + (slot - kidsWidth) / 2;
    const x1 = x + NODE_W / 2;
    const y1 = y + NODE_H;
    for (const kid of kids) {
      const kidWidth = widths.get(kid) ?? NODE_W;
      const childX = cursor + (kidWidth - NODE_W) / 2;
      const childY = PAD + (depth + 1) * (NODE_H + GAP_Y);
      const x2 = childX + NODE_W / 2;
      const y2 = childY;
      edges.push({ x1, y1, x2, y2, midY: (y1 + y2) / 2 });
      place(kid, cursor, depth + 1);
      cursor += kidWidth + GAP_X;
    }
  };

  place(project.rootId, PAD, 0);
  const rootSlot = widths.get(project.rootId) ?? NODE_W;
  let maxDepth = 0;
  for (const box of boxes) {
    maxDepth = Math.max(maxDepth, Math.round((box.y - PAD) / (NODE_H + GAP_Y)));
  }
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const links: LayoutLink[] = [];
  for (const square of Object.values(project.squares)) {
    const from = byId.get(square.id);
    if (!from) continue;
    for (const targetId of square.linkIds ?? []) {
      const to = byId.get(targetId);
      if (!to || targetId === square.id) continue;
      const x1 = from.x + NODE_W / 2;
      const y1 = from.y + NODE_H / 2;
      const x2 = to.x + NODE_W / 2;
      const y2 = to.y + NODE_H / 2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      links.push({
        x1,
        y1,
        x2,
        y2,
        cx: (x1 + x2) / 2 + (-dy / len) * 36,
        cy: (y1 + y2) / 2 + (dx / len) * 36,
      });
    }
  }
  return {
    boxes,
    edges,
    links,
    width: rootSlot + PAD * 2,
    height: PAD + (maxDepth + 1) * NODE_H + maxDepth * GAP_Y + PAD,
  };
}
