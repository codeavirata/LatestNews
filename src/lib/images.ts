/** Reads the real type from the file itself, not from what a browser or server claims. */
export function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const s = String.fromCharCode(...b.slice(0, 12));
  return s.startsWith("RIFF") && s.endsWith("WEBP") ? "image/webp" : null;
}

/** Width and height of a JPEG or PNG, from its header. */
export function dimensions(b: Uint8Array): { width: number; height: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), mime = sniff(b);
  if (mime === "image/png" && b.length > 24) return { width: v.getUint32(16), height: v.getUint32(20) };
  if (mime !== "image/jpeg") return null;
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { width: v.getUint16(i + 7), height: v.getUint16(i + 5) };
    i += 2 + v.getUint16(i + 2);
  }
  return null;
}
