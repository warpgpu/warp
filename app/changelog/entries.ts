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
  { id: "site", date: "2026-12-15", pr: "8" },
  { id: "mcp", date: "2026-12-15", pr: "7" },
  { id: "orders", date: "2026-12-15", pr: "6" },
  { id: "market", date: "2026-12-15", pr: "5" },
  { id: "akash", date: "2026-12-15", pr: "4" },
  { id: "topups", date: "2026-12-15", pr: "3" },
  { id: "signin", date: "2026-12-15", pr: "2" },
  { id: "money", date: "2026-12-15", pr: "1" },
];
