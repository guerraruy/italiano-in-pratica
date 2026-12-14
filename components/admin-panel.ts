export const adminPanel = "rounded-2xl border border-slate-200 bg-white shadow-sm";

export function normalizeAdminSearch(text: string) {
  return text.toLocaleLowerCase("it-IT").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
