// @vitest-environment node
import { describe, expect, it } from "vitest";
import { localMediaProxyEnabled } from "./localMediaProxy";

describe("proxy de mídia local", () => {
  it("liga no desenvolvimento e no modo rápido local; em produção fica fechado", () => {
    expect(localMediaProxyEnabled({ NODE_ENV: "development" })).toBe(true);
    expect(localMediaProxyEnabled({ NODE_ENV: "production", VITRY_LOCAL_MEDIA_PROXY: "1" })).toBe(true);
    expect(localMediaProxyEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(localMediaProxyEnabled({ NODE_ENV: "production", VITRY_LOCAL_MEDIA_PROXY: "true" })).toBe(false);
  });
});
