import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { openBranchesStore, type BranchesStore } from "../src/lib/storage";
import { addLink, applyBranchCount, assignMedia, branchDesignation, createProject, renameProject, setSquareLabel } from "../src/lib/tree";

const stores: BranchesStore[] = [];

afterEach(() => {
  for (const store of stores) store.close();
  stores.length = 0;
});

describe("saved files", () => {
  it("keeps each file and its media separate", async () => {
    const store = await openBranchesStore(`branches-test-${crypto.randomUUID()}`);
    stores.push(store);
    let first = createProject("Alpha", 10);
    first = applyBranchCount(first, first.rootId, 2, 20).project;
    const child = first.squares[first.rootId].childIds[0];
    first = assignMedia(first, child, { id: "pic", mime: "image/png", name: "a.png" }, 30).project;
    await store.saveMedia({
      id: "pic",
      projectId: first.id,
      blob: new Blob(["png-bytes"], { type: "image/png" }),
      mime: "image/png",
      name: "a.png",
    });
    await store.saveProject(first);

    const second = createProject("Beta", 40);
    await store.saveProject(second);

    const names = (await store.list()).map((project) => project.name).sort();
    expect(names).toEqual(["Alpha", "Beta"]);

    first = setSquareLabel(first, child, "Porch");
    const other = first.squares[first.rootId].childIds[1];
    first = addLink(first, child, other).project;
    await store.saveProject(first);

    const loaded = await store.load(first.id);
    expect(loaded?.project.squares[child].number).toBe(2);
    expect(loaded?.project.squares[child].label).toBe("Porch");
    expect(loaded?.project.squares[child].linkIds).toEqual([other]);
    expect(branchDesignation(loaded!.project, child)).toBe("Branch 1 of 2");
    expect(await loaded!.media[0].blob.text()).toBe("png-bytes");

    await store.saveProject(renameProject(loaded!.project, "Alpha two", 50));
    expect((await store.load(first.id))?.project.name).toBe("Alpha two");

    await store.deleteProject(first.id);
    expect(await store.load(first.id)).toBeNull();
    expect(await store.list()).toHaveLength(1);
    expect((await store.list())[0].name).toBe("Beta");
  });
});
