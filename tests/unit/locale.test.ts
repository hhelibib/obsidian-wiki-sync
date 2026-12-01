import { describe, expect, it } from "vitest";
import { publicPagePath, resolveWikiLocale } from "../../src/content/locale";

const site = { primary: "zh-CN", active: ["zh-CN"], forcePrefix: false };

describe("locale helpers", () => {
  it("aligns a short language code to the only enabled locale", () => {
    expect(resolveWikiLocale("zh", site)).toEqual({ locale: "zh-CN", remappedFrom: "zh" });
    expect(resolveWikiLocale("", site)).toEqual({ locale: "zh-CN" });
    expect(resolveWikiLocale("zh-cn", site)).toEqual({ locale: "zh-CN", remappedFrom: "zh-cn" });
  });

  it("builds the public path from the primary locale", () => {
    expect(publicPagePath("home", "zh-CN", site)).toBe("/");
    expect(publicPagePath("guide/start", "zh-CN", site)).toBe("/guide/start");
    expect(publicPagePath("guide/start", "en", { ...site, active: ["zh-CN", "en"] })).toBe("/en/guide/start");
  });

  it("refuses a locale the site does not enable", () => {
    expect(() => resolveWikiLocale("en", site)).toThrow(/zh-CN/);
    expect(() => resolveWikiLocale("zh", { primary: "zh-CN", active: ["zh-CN", "zh-TW"] })).toThrow(/zh-TW/);
  });

  it("falls back when the site has no locale list", () => {
    expect(resolveWikiLocale("en", undefined)).toEqual({ locale: "en" });
    expect(resolveWikiLocale("", undefined)).toEqual({ locale: "zh" });
  });
});
