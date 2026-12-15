// The changelog. Newest first. One entry per change a user can see.
//
// Text: give `title` and `what` in plain English, or leave them out and add
// keys `changelog.<id>.title` and `changelog.<id>.what` to lib/i18n/en.ts so
// the entry is translated with the rest of the site.
// pr: the pull request number ("12") or its full URL. Empty until it merges.

export interface ChangelogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  pr: string;
  title?: string;
  what?: string;
}

export const ENTRIES: ChangelogEntry[] = [
  { id: "site", date: "2026-12-15", pr: "" },
  { id: "mcp", date: "2026-12-15", pr: "" },
  { id: "orders", date: "2026-12-15", pr: "" },
  { id: "market", date: "2026-12-15", pr: "" },
  { id: "akash", date: "2026-12-15", pr: "" },
  { id: "topups", date: "2026-12-15", pr: "" },
  { id: "signin", date: "2026-12-15", pr: "" },
  { id: "money", date: "2026-12-15", pr: "" },
];
