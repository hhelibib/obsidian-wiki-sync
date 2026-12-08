import { describe, expect, it } from "vitest";
import { resolveDocumentIdentity } from "../../src/identity/identity-resolver";
import { assertStableDocumentIdAfterMove, findIdentityCollisions } from "../../src/identity/identity-validator";

describe("resolveDocumentIdentity", () => {
  it("resolves by documentId and keeps path as location only", () => {
    const result = resolveDocumentIdentity({
      siteId: "wiki-main",
      documentId: "doc_1",
      versionCode: "1.0.0",
      locale: "zh-CN",
      localPath: "技术文档/a.md",
      remotePath: "/docs/a",
    });
    expect(result.status).toBe("resolved");
    expect(result.identity?.documentId).toBe("doc_1");
    expect(result.identity?.localPath).toBe("技术文档/a.md");
  });

  it("does not auto-claim path-only candidates", () => {
    const result = resolveDocumentIdentity({
      siteId: "wiki-main",
      locale: "zh-CN",
      localPath: "技术文档/new.md",
      remotePath: "/docs/new",
    });
    expect(result.status).toBe("unclaimed");
    expect(result.candidates.some((c) => c.source === "path")).toBe(true);
  });

  it("marks needs-version-initialization without forging a version", () => {
    const result = resolveDocumentIdentity({
      siteId: "wiki-main",
      documentId: "doc_1",
      locale: "zh-CN",
    });
    expect(result.status).toBe("needs-version-initialization");
    expect(result.identity?.versionCode).toBeUndefined();
  });

  it("reports conflict on duplicate documentId locations", () => {
    const collisions = findIdentityCollisions([
      { siteId: "s", documentId: "d", locale: "zh-CN", localPath: "a.md" },
      { siteId: "s", documentId: "d", locale: "zh-CN", localPath: "b.md" },
    ]);
    expect(collisions[0]?.code).toBe("duplicate-documentId");
  });

  it("keeps documentId stable across move/rename", () => {
    const ok = assertStableDocumentIdAfterMove(
      { siteId: "s", documentId: "d", locale: "zh-CN", localPath: "old.md", remotePath: "/old" },
      { siteId: "s", documentId: "d", locale: "zh-CN", localPath: "new.md", remotePath: "/new" },
    );
    expect(ok).toEqual({ ok: true });
    const bad = assertStableDocumentIdAfterMove(
      { siteId: "s", documentId: "d1", locale: "zh-CN", localPath: "old.md" },
      { siteId: "s", documentId: "d2", locale: "zh-CN", localPath: "new.md" },
    );
    expect(bad.ok).toBe(false);
  });
});
