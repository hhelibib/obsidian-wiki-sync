import { describe, expect, it } from "vitest";
import {
  inferSyncErrorCodeFromMessage,
  mapMappingErrorToSyncErrorCode,
  mapVersionGateToSyncErrorCode,
} from "../../src/types/error-codes";

describe("SyncErrorCode mappers (07 §11)", () => {
  it("maps mapping codes", () => {
    expect(mapMappingErrorToSyncErrorCode("ambiguous")).toBe("MAPPING_AMBIGUOUS");
    expect(mapMappingErrorToSyncErrorCode("no-match")).toBe("MAPPING_NOT_FOUND");
    expect(mapMappingErrorToSyncErrorCode("path-escape")).toBe("PATH_OUTSIDE_ROOT");
  });

  it("maps version gate codes", () => {
    expect(mapVersionGateToSyncErrorCode("downgrade-blocked")).toBe("VERSION_DOWNGRADE_BLOCKED");
    expect(mapVersionGateToSyncErrorCode("invalid-local")).toBe("VERSION_INVALID");
  });

  it("infers from messages", () => {
    expect(inferSyncErrorCodeFromMessage("legacyPathMismatch：旧 wikiPath")).toBe("LEGACY_PATH_MISMATCH");
    expect(inferSyncErrorCodeFromMessage("metadata block duplicated")).toBe("METADATA_BLOCK_DUPLICATED");
  });
});
