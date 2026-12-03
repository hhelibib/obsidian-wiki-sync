import { describe, expect, it } from "vitest";
import { buildDiagnosticExport, redactSecrets, renderDiagnosticMarkdown } from "../../src/plugin/diagnostics";

describe("diagnostic export redaction", () => {
  it("strips tokens, JWTs, emails and does not include the site URL", () => {
    const snapshot = buildDiagnosticExport({
      generatedAt: 1,
      pluginVersion: "0.4.0",
      minAppVersion: "1.11.5",
      settings: {
        baseUrl: "https://wiki.example.com",
        apiToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.aaaa.bbbbbbbbbb",
        siteId: "00000000-0000-4000-8000-000000000000",
        locale: "zh-CN",
        publishState: "published",
        assetFolder: "attachments",
        queueServerRender: true,
        requireReviewBeforeVersionPublish: false,
      },
      recordCount: 3,
      assetCount: 1,
      historyCount: 2,
      lastOperator: { name: "Ada", email: "ada@example.com", userId: "u1" },
      mapping: { hasConfig: false },
      documents: [{ documentId: "usage-guide", versions: 1 }],
    });
    const json = JSON.stringify(snapshot);
    expect(json).not.toContain("wiki.example.com");
    expect(json).not.toContain("eyJ");
    expect(json).not.toContain("ada@example.com");
    expect(json).not.toMatch(/apiToken/);
    expect(snapshot.settings.tokenConfigured).toBe(true);
    expect(snapshot.settings.baseUrlConfigured).toBe(true);
    expect(snapshot.settings.baseUrlProtocol).toBe("https");
    expect(snapshot.settings.siteConfigured).toBe(true);
    expect(snapshot.lastOperator).toEqual({ name: "Ada", identified: true });
    const markdown = renderDiagnosticMarkdown(snapshot);
    expect(markdown).toContain("0.4.0");
    expect(markdown).not.toContain("wiki.example.com");
    expect(markdown).not.toContain("ada@example.com");
  });

  it("redacts secret keys in arbitrary objects", () => {
    const redacted = redactSecrets({
      Authorization: "Bearer secret-value",
      nested: { api_key: "abc", note: "safe" },
    });
    expect(redacted).toEqual({
      Authorization: "<redacted>",
      nested: { api_key: "<redacted>", note: "safe" },
    });
  });
});