import { describe, expect, it } from "vitest";
import { resolvePullPath, UnsafePullPathError } from "../../src/pull/resolver";

describe("resolvePullPath", () => {
  it("maps a folder pull onto a local root without writing the vault root", () => {
    const resolved = resolvePullPath({
      remotePath: "engineering/api/oauth/overview",
      remoteRoot: "engineering/api",
      localRoot: "Knowledge/Wiki/API",
      locale: "en",
      localeLayout: "folder",
    });
    expect(resolved.localPath).toBe("Knowledge/Wiki/API/en/oauth/overview.md");
    const single = resolvePullPath({
      remotePath: "engineering/api/auth",
      remoteRoot: "engineering/api",
      localRoot: "Knowledge/Wiki/API",
      locale: "zh-CN",
      localeLayout: "single",
    });
    expect(single.localPath).toBe("Knowledge/Wiki/API/auth.md");
    const suffix = resolvePullPath({
      remotePath: "engineering/api/auth",
      remoteRoot: "engineering/api",
      localRoot: "Knowledge/Wiki/API",
      locale: "en",
      localeLayout: "suffix",
    });
    expect(suffix.localPath).toBe("Knowledge/Wiki/API/auth.en.md");
  });

  it("rejects vault-root targets and unsafe path segments", () => {
    expect(() => resolvePullPath({
      remotePath: "a/b",
      remoteRoot: "",
      localRoot: "",
      locale: "en",
      localeLayout: "single",
    })).toThrow(UnsafePullPathError);
    expect(() => resolvePullPath({
      remotePath: "a/../secret",
      remoteRoot: "a",
      localRoot: "Wiki",
      locale: "en",
      localeLayout: "single",
    })).toThrow(/非法|越界|\.\./);
    expect(() => resolvePullPath({
      remotePath: "docs/outside",
      remoteRoot: "engineering",
      localRoot: "Wiki",
      locale: "en",
      localeLayout: "single",
    })).toThrow(/不在所选远端目录/);
  });

  it("sanitizes Windows reserved characters", () => {
    const resolved = resolvePullPath({
      remotePath: "docs/foo:bar",
      remoteRoot: "docs",
      localRoot: "Wiki",
      locale: "en",
      localeLayout: "single",
    });
    expect(resolved.localPath).toBe("Wiki/foo_bar.md");
    expect(resolved.sanitized).toBe(true);
    expect(resolved.originalRemotePath).toBe("docs/foo:bar");
  });
});
