import { describe, expect, it } from "vitest";
import { buildLostWorld, LOST_WORLD_MAX, LOST_WORLD_MIN, lostWorldName } from "../src/lib/lostWorld";
import { branchDesignation, collectSubtree, createProject, parseProject, serializeProject } from "../src/lib/tree";
import { buildViewerHtml, toViewerSquares } from "../src/lib/viewerHtml";

describe("Lost World", () => {
  it("builds a reachable world and hides the branch total", () => {
    for (const seed of [1, 7, 99, 123456, 99991]) {
      const { project } = buildLostWorld({ seed, name: "Lost World", now: 10 });
      const ids = Object.keys(project.squares);
      expect(ids.length).toBeGreaterThanOrEqual(LOST_WORLD_MIN);
      expect(ids.length).toBeLessThanOrEqual(LOST_WORLD_MAX);
      expect(project.lostWorld).toBe(true);
      expect(collectSubtree(project, project.rootId)).toHaveLength(ids.length);
      const labels = new Set<string>();
      for (const square of Object.values(project.squares)) {
        expect(square.childIds.length).toBeLessThanOrEqual(3);
        expect(square.label.length).toBeGreaterThan(0);
        expect(square.branchesChosen).toBe(true);
        labels.add(square.label);
        if (square.parentId) {
          const designation = branchDesignation(project, square.id) ?? "";
          expect(designation).toMatch(/^Branch \d+$/);
          expect(designation).not.toContain(" of ");
        }
      }
      expect(labels.size).toBe(ids.length);
    }
  });

  it("keeps ordinary branch labels and survives save", () => {
    const ordinary = createProject("Trip");
    expect(ordinary.lostWorld).toBeUndefined();
    const { project } = buildLostWorld({ seed: 42, now: 5 });
    const restored = parseProject(serializeProject(project));
    expect(restored.lostWorld).toBe(true);
    expect(Object.keys(restored.squares)).toHaveLength(Object.keys(project.squares).length);
    const html = buildViewerHtml({
      title: restored.name,
      rootId: restored.rootId,
      squares: toViewerSquares(restored, () => null),
    });
    expect(html).not.toMatch(/Branch \d+ of \d+/);
    expect(html).toContain(restored.squares[restored.rootId].label);
  });

  it("names a new file without touching the old one", () => {
    expect(lostWorldName([])).toBe("Lost World");
    expect(lostWorldName(["Lost World"])).toBe("Lost World 2");
  });
});
