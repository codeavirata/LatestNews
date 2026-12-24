/** Folds spelling variants so ज़/ज, हिंदी/हिन्दी and digits compare equal. */
export function fold(input: string): string {
  return input.normalize("NFD").replace(/़/g, "").replace(/[\u200c\u200d]/g, "")
    .replace(/[ङञणनम]्(?=[क-ह])/g, "ं").replace(/ँ/g, "ं")
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).toLowerCase();
}

export const words = (s: string): string[] => fold(s).replace(/(\d)[,](?=\d)/g, "$1").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
