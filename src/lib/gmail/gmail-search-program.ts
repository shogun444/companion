// Builds the local OpenUI Lang program for a Gmail search turn (Requirement 15.3).
// Pure and client-safe: relative imports only.
import { toOpenUIString } from "./draft-builder.ts";

/** `root = GmailSearch("<query>", "<label>")` with both values safely encoded. */
export function buildGmailSearchProgram(query: string, label: string): string {
  return `root = GmailSearch(${toOpenUIString(query)}, ${toOpenUIString(label)})`;
}
