import { defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral";

/** The site's look, on top of Astryx's neutral theme. Rebuild with `npm run build:theme` after a change. */
export const khabarTheme = defineTheme({
  name: "khabar",
  extends: neutralTheme,
  typography: {
    scale: { base: 17, ratio: 1.2 },
    body: { family: "Mukta", fallbacks: "'Noto Sans Devanagari', system-ui, sans-serif" },
    heading: { family: "Poppins", fallbacks: "'Noto Sans Devanagari', system-ui, sans-serif", weight: "600" },
  },
  tokens: {
    "--color-accent": ["#c8105a", "#ff86b3"],
    "--color-on-accent": ["#ffffff", "#33041a"],
    "--color-text-accent": ["#c8105a", "#ff9bc0"],
    "--color-icon-accent": ["#c8105a", "#ff9bc0"],
    "--color-accent-muted": ["#fde7f0", "#4a1a30"],
    "--color-background-body": ["#ffffff", "#0f1524"],
    "--color-background-surface": ["#ffffff", "#0f1524"],
    "--color-background-card": ["#ffffff", "#1a2235"],
    "--color-background-popover": ["#ffffff", "#1a2235"],
    "--color-background-muted": ["#f1f4f9", "#1a2235"],
    "--color-text-primary": ["#141b2d", "#eef2fa"],
    "--color-text-secondary": ["#535d76", "#a9b4cb"],
    "--color-icon-primary": ["#141b2d", "#eef2fa"],
    "--color-icon-secondary": ["#535d76", "#a9b4cb"],
    "--color-border": ["#e2e7f0", "#2c364c"],
    "--color-border-control": ["#8791a8", "#6d7890"],
    "--color-border-emphasized": ["#c5cddb", "#46526c"],
    "--color-background-orange": ["#ffe6d1", "#4a2c17"], "--color-text-orange": ["#8a3a00", "#ffb27d"],
    "--color-background-blue": ["#dceaff", "#1b3156"], "--color-text-blue": ["#0b4aa8", "#a5c8ff"],
    "--color-background-red": ["#ffe0dd", "#4e2120"], "--color-text-red": ["#a11717", "#ffada7"],
    "--color-background-green": ["#d3f5e1", "#143b29"], "--color-text-green": ["#08603a", "#8fdfb4"],
    "--color-background-cyan": ["#d0f2f9", "#123a45"], "--color-text-cyan": ["#045d73", "#85d9ee"],
    "--color-background-purple": ["#ebe3ff", "#32265c"], "--color-text-purple": ["#5a2fb3", "#cbb5ff"],
    "--color-background-pink": ["#ffe0ee", "#4d1d35"], "--color-text-pink": ["#a1125c", "#ffa8cf"],
    "--color-background-yellow": ["#fff0bf", "#433512"], "--color-text-yellow": ["#6d4d00", "#f2cf63"],
    "--color-background-teal": ["#d0f4ee", "#133c38"], "--color-text-teal": ["#056057", "#86dccf"],
    "--radius-inner": "8px", "--radius-element": "12px", "--radius-container": "20px", "--radius-page": "28px",
    "--size-element-sm": "36px", "--size-element-md": "44px", "--size-element-lg": "50px",
  },
  components: { button: { base: { borderRadius: "9999px" } }, card: { base: { borderRadius: "20px" } }, token: { base: { borderRadius: "9999px" } } },
});
