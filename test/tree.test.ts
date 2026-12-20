import { describe, expect, it } from "vitest";
import { layoutTree, NODE_H, NODE_W } from "../src/lib/layout";
import { exportWarning, HTML_WARN_BYTES } from "../src/lib/media";
import {
  addLink,
  applyBranchCount,
  assignMedia,
  branchDesignation,
  branchLinkLabel,
  branchLinkParts,
  createProject,
  parseProject,
  removalPlan,
  renameProject,
  serializeProject,
  removeLink,
  setSquareLabel,
  squareTitle,
  viewerTitle,
} from "../src/lib/tree";

describe("tree numbering and branches", () => {
  it("starts with Square 1 as the root", () => {
    const project = createProject("Trip", 1_000);
    expect(project.name).toBe("Trip");
    expect(project.squares[project.rootId].number).toBe(1);
    expect(project.squares[project.rootId].childIds).toEqual([]);
    expect(branchDesignation(project, project.rootId)).toBeNull();
    expect(squareTitle(1)).toBe("Square 1");
  });

  it("asks for a branch count only the first time a square is filled", () => {
    let project = createProject("Trip");
    const root = project.rootId;
    let assigned = assignMedia(project, root, { id: "m1", mime: "image/gif", name: "a.gif" });
    expect(assigned.ask).toBe(true);
    project = applyBranchCount(assigned.project, root, 0).project;
    assigned = assignMedia(project, root, { id: "m2", mime: "image/jpeg", name: "b.jpg" });
    expect(assigned.ask).toBe(false);
    expect(assigned.project.squares[root].media?.id).toBe("m2");
    expect(assigned.project.squares[root].branchesChosen).toBe(true);
  });

  it("numbers children in creation order and labels them against their parent", () => {
    let project = createProject("Trip");
    project = applyBranchCount(project, project.rootId, 3).project;
    const children = project.squares[project.rootId].childIds.map((id) => project.squares[id]);
    expect(children.map((square) => square.number)).toEqual([2, 3, 4]);
    expect(children.map((square) => branchDesignation(project, square.id))).toEqual([
      "Branch 1 of 3",
      "Branch 2 of 3",
      "Branch 3 of 3",
    ]);
    expect(branchLinkLabel(project, children[1].id)).toBe("Branch 2 of 3 · Square 3");

    const middle = children[1].id;
    project = assignMedia(project, middle, { id: "m", mime: "video/mp4", name: "c.mp4" }).project;
    project = applyBranchCount(project, middle, 2).project;
    const grandchildren = project.squares[middle].childIds.map((id) => project.squares[id]);
    expect(grandchildren.map((square) => square.number)).toEqual([5, 6]);
    expect(branchDesignation(project, grandchildren[0].id)).toBe("Branch 1 of 2");
    expect(branchLinkLabel(project, grandchildren[1].id)).toBe("Branch 2 of 2 · Square 6");
  });

  it("keeps existing numbers when branches are removed and does not reuse them", () => {
    let project = createProject("Trip");
    project = applyBranchCount(project, project.rootId, 2).project;
    const kept = project.squares[project.rootId].childIds[0];
    const keptNumber = project.squares[kept].number;
    project = applyBranchCount(project, project.rootId, 0).project;
    expect(project.squares[kept]).toBeUndefined();
    project = applyBranchCount(project, project.rootId, 1).project;
    const fresh = project.squares[project.rootId].childIds[0];
    expect(project.squares[fresh].number).toBeGreaterThan(keptNumber);
    expect(branchDesignation(project, fresh)).toBe("Branch 1 of 1");
  });

  it("updates the of-N label when a parent loses a later branch", () => {
    let project = createProject("Trip");
    project = applyBranchCount(project, project.rootId, 3).project;
    const first = project.squares[project.rootId].childIds[0];
    project = applyBranchCount(project, project.rootId, 2).project;
    expect(branchDesignation(project, first)).toBe("Branch 1 of 2");
    expect(project.squares[first].number).toBe(2);
  });

  it("flags media in a subtree before those branches are removed", () => {
    let project = createProject("Trip");
    project = applyBranchCount(project, project.rootId, 2).project;
    const second = project.squares[project.rootId].childIds[1];
    project = assignMedia(project, second, { id: "m", mime: "image/png", name: "p.png" }).project;
    project = applyBranchCount(project, second, 1).project;
    const grandchild = project.squares[second].childIds[0];
    project = assignMedia(project, grandchild, { id: "g", mime: "image/gif", name: "g.gif" }).project;
    const plan = removalPlan(project, project.rootId, 1);
    expect(plan.mediaCount).toBe(2);
    expect(plan.removeIds).toContain(second);
    expect(plan.removeIds).toContain(grandchild);
    const emptyPlan = removalPlan(project, project.rootId, 2);
    expect(emptyPlan.mediaCount).toBe(0);
  });

  it("refuses more than the per-square cap and blank names", () => {
    const project = createProject("   ");
    expect(project.name).toBe("Untitled");
    expect(() => applyBranchCount(project, project.rootId, 41)).toThrow(/40/);
    expect(renameProject(project, "  Summer   trip  ").name).toBe("Summer trip");
  });

  it("round-trips through JSON and rejects a loop", () => {
    let project = createProject("Trip", 50);
    project = applyBranchCount(project, project.rootId, 2, 60).project;
    const restored = parseProject(serializeProject(project));
    expect(restored).toEqual(project);

    const broken = structuredClone(project);
    const child = broken.squares[broken.rootId].childIds[0];
    broken.squares[child].childIds = [broken.rootId];
    expect(() => parseProject(broken)).toThrow(/loop/);

    const low = structuredClone(project);
    low.nextNumber = 1;
    expect(parseProject(low).nextNumber).toBeGreaterThan(1);
  });
});

describe("square names", () => {
  it("uses a typed name on the link and falls back when it is cleared", () => {
    let project = createProject("Trip");
    project = applyBranchCount(project, project.rootId, 2).project;
    const [first, second] = project.squares[project.rootId].childIds;
    project = setSquareLabel(project, first, "  Kitchen   table  ");
    expect(project.squares[first].label).toBe("Kitchen table");
    expect(branchLinkParts(project, first)).toEqual({ label: "Kitchen table", detail: "Branch 1 of 2" });
    expect(viewerTitle(project, first)).toEqual({
      title: "Kitchen table",
      detail: "Branch 1 of 2 · Square 2",
    });
    expect(branchLinkParts(project, second).label).toBe("Branch 2 of 2 · Square 3");
    expect(branchLinkParts(project, second).detail).toBeNull();
    expect(branchLinkLabel(project, second)).toBe("Branch 2 of 2 · Square 3");

    const long = "x".repeat(80);
    project = setSquareLabel(project, first, long);
    expect(project.squares[first].label).toHaveLength(40);
    project = setSquareLabel(project, first, "   ");
    expect(project.squares[first].label).toBe("");
    expect(branchLinkParts(project, first).label).toBe("Branch 1 of 2 · Square 2");
  });

  it("loads an older file that has no names", () => {
    const project = createProject("Old");
    const raw = JSON.parse(serializeProject(project)) as { squares: Record<string, { label?: string }> };
    for (const square of Object.values(raw.squares)) delete square.label;
    const loaded = parseProject(raw);
    expect(loaded.squares[loaded.rootId].label).toBe("");
    expect(viewerTitle(loaded, loaded.rootId).title).toBe("Square 1");
  });
});

describe("custom links", () => {
  it("connects existing boxes without changing branch counts", () => {
    let project = createProject("Trip");
    project = applyBranchCount(project, project.rootId, 2).project;
    const [first, second] = project.squares[project.rootId].childIds;
    const linked = addLink(project, first, second);
    expect(linked.error).toBeNull();
    project = linked.project;
    expect(project.squares[first].linkIds).toEqual([second]);
    expect(branchDesignation(project, first)).toBe("Branch 1 of 2");
    expect(branchDesignation(project, second)).toBe("Branch 2 of 2");
    expect(addLink(project, first, second).error).toMatch(/already/);
    expect(addLink(project, first, first).error).toMatch(/different/);
    project = removeLink(project, first, second);
    expect(project.squares[first].linkIds).toEqual([]);
  });

  it("keeps a cycle from breaking layout, load, or branch removal", () => {
    let project = createProject("Loop");
    project = applyBranchCount(project, project.rootId, 2).project;
    const [first, second] = project.squares[project.rootId].childIds;
    project = addLink(project, second, project.rootId).project;
    project = addLink(project, first, second).project;
    const layout = layoutTree(project);
    expect(layout.links).toHaveLength(2);
    expect(layout.edges).toHaveLength(2);
    const restored = parseProject(serializeProject(project));
    expect(restored.squares[second].linkIds).toEqual([project.rootId]);
    project = applyBranchCount(project, project.rootId, 1).project;
    expect(project.squares[second]).toBeUndefined();
    expect(project.squares[first].linkIds).toEqual([]);
  });

  it("loads an older file that has no custom links", () => {
    const project = createProject("Old");
    const raw = JSON.parse(serializeProject(project)) as { squares: Record<string, { linkIds?: string[] }> };
    for (const square of Object.values(raw.squares)) delete square.linkIds;
    expect(parseProject(raw).squares[project.rootId].linkIds).toEqual([]);
  });
});

describe("layout", () => {
  it("keeps every square on its own patch and children below their parent", () => {
    let project = createProject("Wide");
    project = applyBranchCount(project, project.rootId, 3).project;
    for (const child of project.squares[project.rootId].childIds) {
      project = applyBranchCount(project, child, 2).project;
    }
    const layout = layoutTree(project);
    const boxes = layout.boxes.map((box) => ({ ...box, id: box.id }));
    expect(boxes).toHaveLength(1 + 3 + 6);
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap = a.x < b.x + NODE_W && a.x + NODE_W > b.x && a.y < b.y + NODE_H && a.y + NODE_H > b.y;
        expect(overlap).toBe(false);
      }
    }
    for (const edge of layout.edges) {
      expect(edge.y2).toBeGreaterThan(edge.y1);
    }
    const rootBox = layout.boxes.find((box) => box.id === project.rootId)!;
    for (const childId of project.squares[project.rootId].childIds) {
      const childBox = layout.boxes.find((box) => box.id === childId)!;
      expect(childBox.y).toBeGreaterThan(rootBox.y);
    }
  });
});

describe("export size warning", () => {
  it("stays quiet for small projects and speaks up for large ones", () => {
    expect(exportWarning(1024)).toBeNull();
    expect(exportWarning(HTML_WARN_BYTES + 1)).toMatch(/HTML export/);
  });
});
