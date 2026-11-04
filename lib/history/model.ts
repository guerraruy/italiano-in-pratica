import { z } from "zod";
export const PAGE_SIZE = 20;
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
// Keep Postgres's microsecond timestamp verbatim in cursors; Date would truncate it.
export const timestamp = z.iso.datetime({ offset: true }).regex(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/);
export const summarySchema = z.object({ id: z.uuid(), edition_id: z.uuid(), submitted_at: timestamp, item_count: count.positive(), correct_count: count, title: z.string().min(1), group_number: count.positive(), family_title: z.string().min(1), revision_number: count.positive() }).strict().refine(a => a.correct_count <= a.item_count);
export type HistorySummary = z.infer<typeof summarySchema>;
export const progressSchema = z.object({ attempts: count, total: count, correct: count, latest: timestamp.nullable(), groups: z.array(z.object({ edition_id: z.uuid(), title: z.string().min(1), group_number: count.positive(), family_title: z.string().min(1), attempts: count.positive(), total: count.positive(), correct: count, latest: timestamp }).strict()) }).strict().superRefine((p,ctx) => {
  if(p.correct>p.total || (p.attempts===0)!==(p.latest===null) || p.groups.some(g=>g.correct>g.total) ||
    p.groups.reduce((s,g)=>s+g.attempts,0)!==p.attempts || p.groups.reduce((s,g)=>s+g.total,0)!==p.total || p.groups.reduce((s,g)=>s+g.correct,0)!==p.correct) ctx.addIssue({ code:"custom",message:"Inconsistent progress" });
});
export type Progress = z.infer<typeof progressSchema>;
export function percentage(correct: number, total: number) { return total ? correct / total * 100 : null; }
export function formatPercentage(correct: number,total: number) { const value=percentage(correct,total); return value===null ? "—" : `${new Intl.NumberFormat("it-IT",{maximumFractionDigits:1}).format(value)}%`; }
export function formatDate(value: string) { return new Intl.DateTimeFormat("it-IT", {dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Rome"}).format(new Date(value)); }

function titleWithoutCount(title: string) {
  return title.replace(/\s*[—–-]\s*\d+ domande(?: disponibili)?\s*$/iu, "");
}
export function hasGenericHistoryTitle(group: { title: string }) {
  return /^(?:Versione|Gruppo)\s+\d+$/iu.test(titleWithoutCount(group.title));
}
// A mutable family label is contextual metadata, never an original attempt title.
export function historyGroupName(group: { title: string; group_number: number }) {
  return hasGenericHistoryTitle(group) ? `Gruppo ${group.group_number}` : titleWithoutCount(group.title);
}
