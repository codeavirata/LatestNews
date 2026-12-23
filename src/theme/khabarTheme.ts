import { defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral";

/** The site's look, on top of Astryx's neutral theme. Rebuild with `npm run build:theme` after a change. */
export const khabarTheme = defineTheme({
  name: "khabar",
  extends: neutralTheme,
  typography: {
    scale: { base: 18, ratio: 1.2 },
    body: { family: "Mukta", fallbacks: "'Noto Sans Devanagari', system-ui, sans-serif" },
    heading: { family: "Mukta", fallbacks: "'Noto Sans Devanagari', system-ui, sans-serif", weight: "700" },
  },
  tokens: {
    "--color-accent": ["#c4161c", "#ff8f8a"],
    "--color-on-accent": ["#ffffff", "#3a0504"],
    "--color-text-accent": ["#c4161c", "#ffa6a1"],
    "--color-icon-accent": ["#c4161c", "#ffa6a1"],
    "--color-accent-muted": ["#fdecec", "#4a1f22"],
    "--color-background-body": ["#ffffff", "#0f1524"],
    "--color-background-surface": ["#ffffff", "#0f1524"],
    "--color-background-card": ["#ffffff", "#1a2235"],
    "--color-background-popover": ["#ffffff", "#1a2235"],
    "--color-background-muted": ["#f1f4f9", "#1a2235"],
    "--color-text-primary": ["#12182a", "#eef2fa"],
    "--color-text-secondary": ["#535d76", "#a9b4cb"],
    "--color-icon-primary": ["#12182a", "#eef2fa"],
    "--color-icon-secondary": ["#535d76", "#a9b4cb"],
    "--color-border": ["#e2e7f0", "#2c364c"],
    "--color-border-control": ["#8791a8", "#6d7890"],
    "--color-border-emphasized": ["#c5cddb", "#46526c"],
    "--color-background-blue": ["#dceaff", "#1b3156"], "--color-text-blue": ["#0b4aa8", "#a5c8ff"],
    "--color-background-red": ["#ffe0dd", "#4e2120"], "--color-text-red": ["#a11717", "#ffada7"],
    "--color-background-green": ["#d3f5e1", "#143b29"], "--color-text-green": ["#08603a", "#8fdfb4"],
    "--color-background-yellow": ["#fff0bf", "#433512"], "--color-text-yellow": ["#6d4d00", "#f2cf63"],
    "--radius-inner": "4px", "--radius-element": "6px", "--radius-container": "6px", "--radius-page": "8px",
    "--size-element-sm": "36px", "--size-element-md": "44px", "--size-element-lg": "50px",
  },
  components: { button: { base: { borderRadius: "6px" } }, card: { base: { borderRadius: "6px" } }, token: { base: { borderRadius: "6px" } } },
});
