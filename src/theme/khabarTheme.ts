import { defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral";

/** The site's look: black type on white with one crimson accent, larger type for Hindi. Rebuild with `npm run build:theme` after a change. */
export const khabarTheme = defineTheme({
  name: "khabar",
  extends: neutralTheme,
  typography: {
    scale: { base: 18, ratio: 1.2 },
    body: { family: "Anek", fallbacks: "'Noto Sans Devanagari', system-ui, sans-serif" },
    heading: { family: "Anek", fallbacks: "'Noto Sans Devanagari', system-ui, sans-serif", weight: "700" },
  },
  tokens: {
    "--color-accent": ["#b3092f", "#ff7a90"],
    "--color-on-accent": ["#ffffff", "#2b0009"],
    "--color-text-accent": ["#a80a2d", "#ff8c9e"],
    "--color-icon-accent": ["#b3092f", "#ff8c9e"],
    "--color-accent-muted": ["#fbe9ec", "#42161f"],
    "--color-background-body": ["#ffffff", "#141414"],
    "--color-background-surface": ["#ffffff", "#1d1d1d"],
    "--color-background-card": ["#ffffff", "#1d1d1d"],
    "--color-background-popover": ["#ffffff", "#262626"],
    "--color-background-muted": ["#f1f2f2", "#272727"],
    "--color-text-primary": ["#000000", "#f3f3f3"],
    "--color-text-secondary": ["#54585a", "#b4b7b8"],
    "--color-icon-primary": ["#000000", "#f3f3f3"],
    "--color-icon-secondary": ["#54585a", "#b4b7b8"],
    "--color-border": ["#dcdede", "#353535"],
    "--color-border-control": ["#7f8486", "#7d8183"],
    "--color-border-emphasized": ["#c6c9c9", "#4c4c4c"],
    "--color-background-blue": ["#dbeafe", "#17304d"], "--color-text-blue": ["#0a4aa3", "#a8d2ff"],
    "--color-background-red": ["#fde3e5", "#4a1d23"], "--color-text-red": ["#a30f22", "#ffb2b8"],
    "--color-background-green": ["#d9f3df", "#173a22"], "--color-text-green": ["#0b5c26", "#9be7a6"],
    "--color-background-yellow": ["#fdf0c8", "#40330f"], "--color-text-yellow": ["#6b4700", "#f5cf5e"],
    "--color-background-orange": ["#fde7d3", "#45290f"], "--color-text-orange": ["#8a3a00", "#fdb876"],
    "--color-background-purple": ["#ece6ff", "#30245c"], "--color-text-purple": ["#4b1ab8", "#c9bfff"],
    "--color-background-pink": ["#fde2f5", "#4a1b3e"], "--color-text-pink": ["#8a0f6b", "#feade3"],
    "--color-background-cyan": ["#d5f1f9", "#0f3743"], "--color-text-cyan": ["#075672", "#9be3f5"],
    "--color-background-teal": ["#d4f3ef", "#103a37"], "--color-text-teal": ["#08574f", "#7fe0d4"],
    "--color-info-muted": ["#f1f2f2", "#272727"], "--color-on-info-muted": ["#000000", "#f3f3f3"], "--color-text-info": ["#54585a", "#b4b7b8"],
    "--radius-inner": "3px", "--radius-element": "4px", "--radius-container": "6px", "--radius-page": "8px",
    "--size-element-sm": "36px", "--size-element-md": "44px", "--size-element-lg": "48px",
  },
});
