import { describe, expect, it } from "vitest";
import { WikiHttpClient, WikiHttpError, isSystemApiKey } from "../../src/api/http-client";
import { SitesApi, siteLabel } from "../../src/api/sites-api";
import { mockTransport } from "../helpers/mock-transport";

const TOKEN = "test-token-placeholder";

function sitesFor(handler: Parameters<typeof mockTransport>[0]) {
  const mocked = mockTransport(handler);
  return {
    sites: new SitesApi(new WikiHttpClient("https://wiki.example.com", TOKEN, mocked.transport)),
    requests: mocked.requests,
  };
}

describe("sites api", () => {
  it("lists enabled sites in label order and drops entries without an id", async () => {
    const { sites, requests } = sitesFor(() => ({
      status: 200,
      json: [
        { id: "site-b", title: "Beta", hostname: "beta.example" },
        { title: "Skipped" },
        { id: "site-a", title: "Alpha", hostname: "alpha.example", isEnabled: false },
      ],
      text: "",
    }));
    const listed = await sites.listSites();
    expect(requests[0]?.url).toBe("https://wiki.example.com/_api/sites");
    expect(listed.map((site) => site.id)).toEqual(["site-a", "site-b"]);
    expect(siteLabel(listed[0]!)).toContain("已停用");
  });

  it("reads the current user and rejects a site payload without an id", async () => {
    const { sites } = sitesFor((request) => {
      if (request.url.endsWith("/users/whoami")) return { status: 200, json: { name: "Example User" }, text: "" };
      return { status: 200, json: {}, text: "" };
    });
    await expect(sites.whoami()).resolves.toBe("Example User");
    await expect(sites.getSite("current")).rejects.toThrow(/id/);
  });

  it("rejects an unrecognizable site list and passes through transport failures", async () => {
    const bad = sitesFor(() => ({ status: 200, json: { sites: [] }, text: "" }));
    await expect(bad.sites.listSites()).rejects.toThrow(/站点列表/);

    const offline = sitesFor(async () => {
      throw new Error("无法连接 Wiki.js：offline");
    });
    await expect(offline.sites.listSites()).rejects.toThrow(/无法连接 Wiki.js/);
  });

  it("recognizes a fake system api key shape", () => {
    expect(isSystemApiKey(fakeJwt({ grp: ["admins"] }))).toBe(true);
    expect(isSystemApiKey(fakeJwt({ sub: "user-placeholder", grp: ["readers"] }))).toBe(false);
    expect(isSystemApiKey("not-a-jwt")).toBe(false);
    expect(new WikiHttpError(401, "nope").status).toBe(401);
  });
});

function fakeJwt(payload: Record<string, unknown>): string {
  const encode = (value: Record<string, unknown>) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none", typ: "JWT" })}.${encode(payload)}.signature`;
}
