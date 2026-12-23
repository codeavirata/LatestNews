const PATHS = {
  home: "M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2",
  trend: "m3 17 6-6 4 4 8-9M15 6h6v6",
  save: "M6 4h12v16l-6-4.5L6 20z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5",
  contrast: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18M12 7l6-1M12 11.5h8.8M12 16l7.5.5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  send: "M21 3 10 14M21 3l-7 18-4-7-7-4z",
  share: "M13 5l7 6.5-7 6.5v-4c-5 0-8 1.5-9.5 4.5C4 13 7 9.3 13 9z",
  layers: "m12 3 9 5-9 5-9-5zM3 13l9 5 9-5",
  news: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2h-1M7.5 9h6M7.5 12.500h6M7.5 16h3.5",
  // One per section, named after its address.
  desh: "M4 20h16M5.5 20v-8.500M10 20v-8.500M14 20v-8.500M18.5 20v-8.500M3.5 9 12 4l8.5 5v2.500h-17z",
  duniya: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18",
  rajniti: "M4 12h16v8H4zM8 12V4h8v8M10.5 8l1.3 1.300L14 7M9 15.500h6",
  karobar: "M7 5h10M7 9h10M7 5h3c5 0 5 8 0 8H7l7 7",
  khel: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM7 4.500c3.5 4 3.5 11 0 15M17 4.500c-3.5 4-3.5 11 0 15",
  manoranjan: "M4 5h16v14H4zM8 5v14M16 5v14M4 9.700h4M4 14.300h4M16 9.700h4M16 14.300h4",
  tech: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  shiksha: "M12 6.500C10 5 7 4.5 3.5 5v13.500c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.500V5C17 4.5 14 5 12 6.500zM12 6.500V20",
  sehat: "M12 20C7 16.5 3.5 13 3.5 9A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8.5 2c0 4-3.5 7.5-8.5 11zM7 11.500h2.500L11 9l2 5 1.3-2.500H17",
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;

const TONES: Record<string, string> = { desh: "blue", duniya: "cyan", rajniti: "purple", karobar: "green", khel: "orange", manoranjan: "pink", tech: "blue", shiksha: "yellow", sehat: "red" };
/** The round symbol that stands for a section. Sections added later get the newspaper. */
export const Disc = ({ section }: { section: string }) => {
  const tone = TONES[section] ?? "teal";
  return <span className="disc" style={{ background: `var(--color-background-${tone})`, color: `var(--color-text-${tone})` }}><Icon name={section in TONES ? (section as IconName) : "news"} /></span>;
};
