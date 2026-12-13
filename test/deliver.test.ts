import { describe, expect, it } from "vitest";
import {
  canOfferShare,
  chromiumShareable,
  downloadsMessage,
  sharePlanFor,
  unsupportedShareMessage,
} from "../src/lib/deliver";

describe("where an export can be saved", () => {
  it("shares an HTML file under its real name", () => {
    const plan = sharePlanFor("Night-walk.html", new Blob(["<html></html>"], { type: "text/html" }));
    expect(plan.file.name).toBe("Night-walk.html");
    expect(plan.file.type).toBe("text/html");
    expect(plan.note).toBeNull();
    expect(chromiumShareable(plan.file.name, plan.file.type)).toBe(true);
  });

  it("rejects the APK types Chrome blocks inside share(), including zip and octet-stream", () => {
    expect(chromiumShareable("Night.apk", "application/vnd.android.package-archive")).toBe(false);
    expect(chromiumShareable("Night.apk", "application/octet-stream")).toBe(false);
    expect(chromiumShareable("Night.zip", "application/zip")).toBe(false);
    expect(chromiumShareable("Night.apk.txt", "text/plain")).toBe(true);
  });

  it("wraps an APK as a text file so Google Drive can take it", async () => {
    const plan = sharePlanFor(
      "Night-walk.apk",
      new Blob(["apk-bytes"], { type: "application/vnd.android.package-archive" }),
    );
    expect(plan.file.name).toBe("Night-walk.apk.txt");
    expect(plan.file.type).toBe("text/plain");
    expect(await plan.file.text()).toBe("apk-bytes");
    expect(plan.note).toContain("Night-walk.apk.txt");
    expect(plan.note).toContain("rename it to Night-walk.apk");
    expect(chromiumShareable(plan.file.name, plan.file.type)).toBe(true);
  });

  it("names the Downloads folder and the file", () => {
    expect(downloadsMessage("Night-walk.apk")).toBe(
      "Saved to your Downloads folder as Night-walk.apk. Open it with the Files app.",
    );
  });

  it("hides the Drive button when file sharing is unavailable", () => {
    const file = new File(["x"], "Night.html", { type: "text/html" });
    expect(canOfferShare(file, () => false)).toBe(false);
    expect(
      canOfferShare(file, () => {
        throw new Error("no share");
      }),
    ).toBe(false);
    expect(canOfferShare(file, () => true)).toBe(true);
    expect(unsupportedShareMessage()).toMatch(/Google Drive isn't listed/);
  });
});
