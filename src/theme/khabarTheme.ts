import { defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral";

/** The site's look: Astryx's own blue on a grey canvas, larger type for Hindi. Rebuild with `npm run build:theme` after a change. */
export const khabarTheme = defineTheme({
  name: "khabar",
  extends: neutralTheme,
  typography: {
    scale: { base: 18, ratio: 1.2 },
    body: { family: "Mukta", fallbacks: "'Noto Sans Devanagari', system-ui, sans-serif" },
    heading: { family: "Mukta", fallbacks: "'Noto Sans Devanagari', system-ui, sans-serif", weight: "700" },
  },
  tokens: {
    "--color-accent": ["#0064e0", "#2694fe"],
    "--color-on-accent": ["#ffffff", "#04182e"],
    "--color-text-accent": ["#0059c8", "#6cb6ff"],
    "--color-icon-accent": ["#0064e0", "#6cb6ff"],
    "--color-accent-muted": ["#e3effe", "#17304d"],
    "--color-background-body": ["#f1f4f7", "#111112"],
    "--color-background-surface": ["#ffffff", "#1f1f22"],
    "--color-background-card": ["#ffffff", "#1f1f22"],
    "--color-background-popover": ["#ffffff", "#28292c"],
    "--color-background-muted": ["#eef1f4", "#2d2e32"],
    "--color-text-primary": ["#0a1317", "#e7eaed"],
    "--color-text-secondary": ["#4c5d6b", "#b0b5bb"],
    "--color-icon-primary": ["#0a1317", "#e7eaed"],
    "--color-icon-secondary": ["#4c5d6b", "#b0b5bb"],
    "--color-border": ["#dfe4e9", "#34363b"],
    "--color-border-control": ["#7e8b97", "#777c84"],
    "--color-border-emphasized": ["#ccd3db", "#494d53"],
    "--color-background-blue": ["#dbeafe", "#17304d"], "--color-text-blue": ["#0a4aa3", "#a8d2ff"],
    "--color-background-red": ["#fde3e5", "#4a1d23"], "--color-text-red": ["#a30f22", "#ffb2b8"],
    "--color-background-green": ["#d9f3df", "#173a22"], "--color-text-green": ["#0b5c26", "#9be7a6"],
    "--color-background-yellow": ["#fdf0c8", "#40330f"], "--color-text-yellow": ["#6b4700", "#f5cf5e"],
    "--color-background-orange": ["#fde7d3", "#45290f"], "--color-text-orange": ["#8a3a00", "#fdb876"],
    "--color-background-purple": ["#ece6ff", "#30245c"], "--color-text-purple": ["#4b1ab8", "#c9bfff"],
    "--color-background-pink": ["#fde2f5", "#4a1b3e"], "--color-text-pink": ["#8a0f6b", "#feade3"],
    "--color-background-cyan": ["#d5f1f9", "#0f3743"], "--color-text-cyan": ["#075672", "#9be3f5"],
    "--color-background-teal": ["#d4f3ef", "#103a37"], "--color-text-teal": ["#08574f", "#7fe0d4"],
    "--color-info-muted": ["#e3effe", "#17304d"],
    "--radius-inner": "6px", "--radius-element": "8px", "--radius-container": "12px", "--radius-page": "16px",
    "--size-element-sm": "36px", "--size-element-md": "44px", "--size-element-lg": "48px",
  },
});
