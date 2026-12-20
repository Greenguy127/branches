import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { addLink, applyBranchCount, assignMedia, createProject, setSquareLabel } from "../src/lib/tree";
import { buildViewerHtml, toViewerSquares } from "../src/lib/viewerHtml";

const GIF = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const VIDEO = "data:video/mp4;base64,AAAA";

function sample() {
  let project = createProject("Night walk");
  project = assignMedia(project, project.rootId, { id: "root-media", mime: "image/gif", name: "root.gif" }).project;
  project = applyBranchCount(project, project.rootId, 2).project;
  const [first, second] = project.squares[project.rootId].childIds;
  project = assignMedia(project, second, { id: "clip", mime: "video/mp4", name: "clip.mp4" }).project;
  project = applyBranchCount(project, second, 1).project;
  const grandchild = project.squares[second].childIds[0];
  const html = buildViewerHtml({
    title: 'Night <walk> & "co"',
    rootId: project.rootId,
    squares: toViewerSquares(project, (id) => {
      if (id === "root-media") return GIF;
      if (id === "clip") return VIDEO;
      return null;
    }),
  });
  return { project, html, first, second, grandchild };
}

describe("HTML export", () => {
  it("embeds media and branch links without any editor", () => {
    const { html, second, grandchild } = sample();
    expect(html).toContain("Branch 1 of 2 · Square 2");
    expect(html).toContain("Branch 2 of 2 · Square 3");
    expect(html).toContain("Branch 1 of 1 · Square 4");
    expect(html).toContain(GIF);
    expect(html).toContain('"mediaKind":"video"');
    expect(html).toContain("document.createElement(\"video\")");
    expect(html).toContain('aria-label="Back"');
    expect(html).not.toContain("How many squares");
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("https://");
    expect(html).not.toContain("http://");
    expect(html).toContain("&lt;walk&gt;");
    expect(html).toContain(second);
    expect(html).toContain(grandchild);
  });

  it("opens at Square 1 and walks into a branch and back", async () => {
    const { html } = sample();
    const window = new Window({ settings: { enableJavaScriptEvaluation: true } });
    window.document.write(html);
    window.document.close();
    await window.happyDOM.waitUntilComplete();
    const current = () => window.document.getElementById("current")?.textContent;
    expect(current()).toBe("Square 1");
    expect(window.document.querySelector("img")?.getAttribute("src")).toBe(GIF);
    expect(window.document.getElementById("back")?.hasAttribute("hidden")).toBe(true);

    const buttons = [...window.document.querySelectorAll(".branch")];
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Branch 1 of 2 · Square 2",
      "Branch 2 of 2 · Square 3",
    ]);
    (buttons[1] as HTMLButtonElement).click();
    expect(current()).toBe("Branch 2 of 2 · Square 3");
    expect(window.document.querySelector("video")?.hasAttribute("controls")).toBe(true);
    expect(window.document.querySelector("video")?.hasAttribute("loop")).toBe(true);
    expect(window.document.getElementById("back")?.hasAttribute("hidden")).toBe(false);

    const deeper = window.document.querySelector(".branch") as HTMLButtonElement;
    expect(deeper.textContent).toBe("Branch 1 of 1 · Square 4");
    deeper.click();
    expect(current()).toBe("Branch 1 of 1 · Square 4");
    (window as unknown as { __branchesBack: () => boolean }).__branchesBack();
    expect(current()).toBe("Branch 2 of 2 · Square 3");
    window.document.getElementById("back")?.dispatchEvent(new window.Event("click"));
    expect(current()).toBe("Square 1");
    expect((window as unknown as { __branchesBack: () => boolean }).__branchesBack()).toBe(false);
    await window.happyDOM.abort();
  });

  it("uses a square name as the link and escapes it in the file", async () => {
    let project = createProject("Named");
    project = applyBranchCount(project, project.rootId, 1).project;
    const child = project.squares[project.rootId].childIds[0];
    const hostile = `</script><img src=x onerror=alert(1)>`;
    project = setSquareLabel(project, child, hostile);
    const html = buildViewerHtml({
      title: "Named",
      rootId: project.rootId,
      squares: toViewerSquares(project, () => null),
    });
    expect(html).not.toContain("</script><img");
    expect(html).toContain("\\u003c/script>");
    const window = new Window({ settings: { enableJavaScriptEvaluation: true } });
    window.document.write(html);
    window.document.close();
    await window.happyDOM.waitUntilComplete();
    const button = window.document.querySelector(".branch") as HTMLButtonElement;
    expect(button.querySelector(".branch-name")?.textContent).toBe(hostile);
    expect(button.querySelector(".branch-detail")?.textContent).toBe("Branch 1 of 1");
    button.click();
    expect(window.document.getElementById("current")?.textContent).toBe(hostile);
    expect(window.document.getElementById("detail")?.textContent).toBe("Branch 1 of 1 · Square 2");
    await window.happyDOM.abort();
  });

  it("follows a custom link in the exported viewer", async () => {
    let project = createProject("Links");
    project = applyBranchCount(project, project.rootId, 2).project;
    const [first, second] = project.squares[project.rootId].childIds;
    project = setSquareLabel(project, second, "Porch");
    project = addLink(project, first, second).project;
    const html = buildViewerHtml({
      title: "Links",
      rootId: project.rootId,
      squares: toViewerSquares(project, () => null),
    });
    const window = new Window({ settings: { enableJavaScriptEvaluation: true } });
    window.document.write(html);
    window.document.close();
    await window.happyDOM.waitUntilComplete();
    (window.document.querySelector(".branch") as HTMLButtonElement).click();
    const custom = [...window.document.querySelectorAll(".branch")].find((button) =>
      button.textContent?.includes("Porch"),
    ) as HTMLButtonElement;
    expect(custom.querySelector(".branch-detail")?.textContent).toBe("Link");
    custom.click();
    expect(window.document.getElementById("current")?.textContent).toBe("Porch");
    await window.happyDOM.abort();
  });
});
