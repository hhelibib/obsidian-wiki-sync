import { describe, expect, it } from "vitest";
import { isLocalHref, publishBlockedReason, stripHeading, transformMarkdown } from "../../src/content/markdown";
import { normalizeWikiPath, pageHref } from "../../src/content/paths";

describe("markdown transform", () => {
  it("rewrites wiki links and leaves code, fences, and external links alone", async () => {
    const source = [
      "See [[Vue Notes|Vue]] and ![[shot.png]]",
      "",
      "```js",
      "[[keep]]",
      "```",
      "",
      "![pic](images/a.png)",
      "[web](https://example.com)",
      "`[[inline]]`",
    ].join("\n");

    const result = await transformMarkdown(
      source,
      async (target) => ({ href: pageHref("zh", normalizeWikiPath(target)) }),
      async (href) => (href.startsWith("http") ? undefined : { href: `/zh/attachments/${href}` }),
    );

    expect(result.markdown).toContain("```js\n[[keep]]\n```");
    expect(result.markdown).toContain("`[[inline]]`");
    expect(result.markdown).toContain("[Vue](/zh/vue-notes)");
    expect(result.markdown).toContain("[web](https://example.com)");
    expect(result.markdown).toContain("![shot.png](/zh/shot.png)");
    expect(result.markdown).toContain("![pic](/zh/attachments/images/a.png)");
    expect(result.errors).toEqual([]);
    expect(normalizeWikiPath(" Tech/Vue_Notes ")).toBe("tech/vue-notes");
  });

  it("keeps an unresolved wiki link and records the warning", async () => {
    const result = await transformMarkdown("See [[Missing#Section|Label]]", async () => ({ warning: "missing page" }), async () => undefined);
    expect(result.markdown).toContain("[[Missing#Section|Label]]");
    expect(result.warnings).toEqual(["missing page"]);
    expect(result.errors).toEqual([]);
  });

  it("passes the heading through to the resolved href", async () => {
    const result = await transformMarkdown(
      "[[Note#Section|Label]]",
      async (target, heading) => ({ href: pageHref("zh", normalizeWikiPath(target), heading), asPageLink: true }),
      async () => undefined,
    );
    expect(result.markdown).toBe("[Label](/zh/note#section)");
  });

  it("classifies local hrefs", () => {
    expect(isLocalHref("images/a.png")).toBe(true);
    expect(isLocalHref("../images/a.png")).toBe(true);
    expect(isLocalHref("https://example.com")).toBe(false);
    expect(isLocalHref("#heading")).toBe(false);
    expect(isLocalHref("/absolute")).toBe(false);
    expect(stripHeading("images/a.png#Part")).toEqual({ path: "images/a.png", heading: "Part" });
  });

  it("blocks publishing when an attachment resolution fails", async () => {
    const result = await transformMarkdown(
      "See ![[shot.png]]",
      async () => ({ failed: true, warning: "upload failed" }),
      async () => undefined,
    );
    expect(result.markdown).toContain("![[shot.png]]");
    expect(publishBlockedReason(result)).toContain("已取消发布");
  });
});
