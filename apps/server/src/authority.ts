import { createRunAuthority, type DeterministicAuthorityHost } from "@plantboy/sim";

/**
 * A co-op room owns the same DOM-free host as solo's Worker adapter. The server has no reducer or
 * browser-owned mutable state path of its own.
 */
export function createServerAuthority(): DeterministicAuthorityHost {
  return createRunAuthority("server");
}
