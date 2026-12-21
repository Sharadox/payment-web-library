/**
 * What became of an event: `handled` (its changes written, once), `duplicate` (handled before: a replay), or
 * `ignored` (another branch's, so another deployment's).
 */
export type ProviderEventOutcome = "handled" | "duplicate" | "ignored";
