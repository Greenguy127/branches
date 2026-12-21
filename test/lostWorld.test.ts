import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { buildLostWorld, LOST_WORLD_MAX, LOST_WORLD_MIN, lostWorldName, paintLostWorld } from "../src/lib/lostWorld";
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

  it("uses a few pooled searches and reuses the cache when search is blocked", async () => {
    const { project, seeds } = buildLostWorld({ seed: 3, now: 8 });
    const squareCount = Object.keys(project.squares).length;
    let searches = 0;
    const hits = Array.from({ length: 40 }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      title: `Komodo dragon ${index}`,
      creator: "Keeper",
      license: "by",
      license_version: "2.0",
      foreign_landing_url: "https://example.com/image",
      width: 1200,
      height: 900,
      tags: [{ name: "lizard" }],
    }));
    const searchUrls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v1/images/?")) {
        searches += 1;
        searchUrls.push(url);
        return new Response(JSON.stringify({ results: hits }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(new Blob(["fake-image-bytes-that-are-long-enough"], { type: "image/jpeg" }), {
        status: 200,
        headers: { "Content-Type": "image/jpeg" },
      });
    }) as typeof fetch;

    const first = await paintLostWorld(project, seeds, fetchImpl);
    expect(searches).toBeGreaterThanOrEqual(2);
    expect(searches).toBeLessThanOrEqual(3);
    expect(searchUrls.every((url) => url.includes("mature=false") && url.includes("page_size=20"))).toBe(true);
    expect(searchUrls.filter((url) => /q=(nebula|eclipse|tar(?:\+|%20)pit|volcano)/.test(url)).length).toBeLessThanOrEqual(1);
    expect(first).toHaveLength(squareCount);
    expect(Object.values(project.squares).every((square) => square.credit?.creator === "Keeper")).toBe(true);
    const ids = Object.values(project.squares).map((square) => square.credit?.title);
    expect(new Set(ids).size).toBe(squareCount);

    const again = buildLostWorld({ seed: 4, now: 9 });
    const blocked = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v1/images/?")) {
        searches += 1;
        return new Response("nope", { status: 429 });
      }
      return new Response(new Blob(["fake-image-bytes-that-are-long-enough"], { type: "image/jpeg" }), {
        status: 200,
        headers: { "Content-Type": "image/jpeg" },
      });
    }) as typeof fetch;
    const before = searches;
    await paintLostWorld(again.project, again.seeds, blocked);
    expect(searches - before).toBeLessThanOrEqual(3);
    expect(Object.values(again.project.squares).every((square) => square.credit?.creator === "Keeper")).toBe(true);
  });

  it("keeps scenery to a small share and ignores the old search cache", async () => {
    const { openDB } = await import("idb");
    const old = await openDB("branches-openverse", 1, {
      upgrade(database) {
        database.createObjectStore("searches", { keyPath: "query" });
      },
    });
    await old.put("searches", {
      query: "__recent_pool__",
      savedAt: Date.now(),
      results: [{ id: "11111111-1111-4111-8111-111111111111", title: "Old nebula", creator: "OldScenery", license: "by" }],
    });
    old.close();

    const creatureHits = Array.from({ length: 40 }, (_, index) => ({
      id: `22222222-2222-4222-8222-${String(index).padStart(12, "0")}`,
      title: `Anglerfish ${index}`,
      creator: "Keeper",
      license: "by",
      tags: [{ name: "fish" }],
      width: 1200,
      height: 900,
    }));
    const sceneryHits = Array.from({ length: 20 }, (_, index) => ({
      id: `33333333-3333-4333-8333-${String(index).padStart(12, "0")}`,
      title: `Empty nebula ${index}`,
      creator: "Sky",
      license: "by",
      width: 1200,
      height: 900,
    }));
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v1/images/?")) {
        const scenery = /q=(nebula|eclipse|tar(?:\+|%20)pit|volcano)/.test(url);
        return new Response(JSON.stringify({ results: scenery ? sceneryHits : creatureHits }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(new Blob(["fake-image-bytes-that-are-long-enough"], { type: "image/jpeg" }), {
        status: 200,
        headers: { "Content-Type": "image/jpeg" },
      });
    }) as typeof fetch;

    for (const seed of [11, 18, 27, 64, 90]) {
      const { project, seeds } = buildLostWorld({ seed, now: 20 + seed });
      await paintLostWorld(project, seeds, fetchImpl);
      const squares = Object.values(project.squares);
      const sceneryCount = squares.filter((square) => square.credit?.creator === "Sky").length;
      expect(squares.every((square) => square.credit?.creator !== "OldScenery")).toBe(true);
      expect(sceneryCount).toBeLessThanOrEqual(Math.floor(squares.length / 4));
      expect(squares.filter((square) => square.credit?.creator === "Keeper").length).toBeGreaterThan(sceneryCount);
    }
  });

  it("names a new file without touching the old one", () => {
    expect(lostWorldName([])).toBe("Lost World");
    expect(lostWorldName(["Lost World"])).toBe("Lost World 2");
  });
});
