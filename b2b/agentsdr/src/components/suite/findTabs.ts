export const FIND_TABS = [
  ["finder", "Finder"], ["explee", "Explee"], ["overture", "Overture Maps"], ["osm", "OpenStreetMap"], ["crawl", "Common Crawl"],
  ["domains", "Domain names"], ["technology", "Technology"], ["websites", "Contacts from websites"], ["signals", "Buying signals"], ["files", "Files and datasets"],
] as const;
export type FindTab = (typeof FIND_TABS)[number][0];
export const findTab = (value: unknown, first: FindTab): FindTab => FIND_TABS.find(([key]) => key === value)?.[0] ?? first;
