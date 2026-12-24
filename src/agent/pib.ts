/* The Press Information Bureau: one national feed in Hindi, and one feed for each regional office, in English.
   Most regional releases link to a Hindi version, which the agent then reads instead. */

export const PIB = "पीआईबी";
const feed = (region: number, lang: number) => `https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=${lang}&Regid=${region}&reg=${region}`;
const OFFICES: [number, string][] = [
  [1, "मुंबई"], [5, "हैदराबाद"], [6, "चेन्नई"], [17, "चंडीगढ़"], [19, "कोलकाता"], [20, "बेंगलुरु"], [21, "भुवनेश्वर"], [22, "अहमदाबाद"], [23, "गुवाहाटी"], [24, "तिरुवनंतपुरम"],
  [30, "इंफाल"], [31, "मिज़ोरम"], [32, "अगरतला"], [33, "गंगटोक"], [34, "कोहिमा"], [35, "शिलांग"], [36, "ईटानगर"], [37, "लखनऊ"], [38, "भोपाल"], [39, "जयपुर"], [40, "पटना"], [41, "रांची"], [42, "शिमला"],
  [43, "रायपुर"], [44, "जम्मू-कश्मीर"], [45, "विजयवाड़ा"], [46, "देहरादून"],
];
export const PIB_FEEDS: [string, string][] = [[`${PIB} दिल्ली`, feed(3, 2)], ...OFFICES.map(([n, name]): [string, string] => [`${PIB} ${name}`, feed(n, 1)])];

const HOST = /(^|\.)pib\.gov\.in$/;
export const isPib = (url: string) => { try { return HOST.test(new URL(url).hostname); } catch { return false; } };
/** The number in a release's address. Later releases have higher numbers. */
export const releaseNumber = (url: string) => Number(/PRID=(\d+)/i.exec(url)?.[1] ?? 0);
/** One address for each release, whichever office's feed it came from. */
export const releaseUrl = (n: number) => `https://www.pib.gov.in/PressReleasePage.aspx?PRID=${n}`;
/** Naming a region and language spares the site a redirect. */
export const pageUrl = (n: number) => `${releaseUrl(n)}&reg=3&lang=2`;
/** The number of the Hindi version, when an English release has one. */
export const hindiVersion = (html: string) => Number(/PressReleasePage\.aspx\?PRID=(\d+)["'][^>]*>\s*(?:Hindi|हिन्दी|हिंदी)/i.exec(html)?.[1] ?? 0);
