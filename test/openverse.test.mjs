import { once } from "node:events";
import { describe, expect, it } from "vitest";
import { parseProject, serializeProject, createProject } from "../src/lib/tree.ts";
import { createApp } from "../server/index.mjs";

describe("Openverse credits and proxy", () => {
  it("keeps a saved credit and drops a broken one", () => {
    const project = createProject("Lost World");
    const root = project.squares[project.rootId];
    root.credit = {
      title: "Fossil",
      creator: "A. Keeper",
      license: "CC BY 2.0",
      sourceUrl: "https://example.com/fossil",
    };
    const restored = parseProject(serializeProject(project));
    expect(restored.squares[restored.rootId].credit?.creator).toBe("A. Keeper");

    const broken = JSON.parse(serializeProject(project));
    broken.squares[project.rootId].credit = { title: "Nope" };
    expect(parseProject(broken).squares[project.rootId].credit).toBeUndefined();
  });

  it("refuses an image id that is not an Openverse id", async () => {
    const server = createApp().listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      const response = await fetch(`http://127.0.0.1:${port}/api/openverse-image/not-an-id`);
      expect(response.status).toBe(400);
    } finally {
      server.close();
    }
  });
});
