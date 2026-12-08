export type {
  IdentityBinding,
  IdentityCandidate,
  IdentityResolution,
  IdentityResolutionStatus,
} from "./document-identity";
export { resolveDocumentIdentity } from "./identity-resolver";
export type { IdentityResolverIndex, ResolveIdentityInput } from "./identity-resolver";
export { findIdentityCollisions, assertStableDocumentIdAfterMove } from "./identity-validator";
export type { IdentityCollision } from "./identity-validator";
