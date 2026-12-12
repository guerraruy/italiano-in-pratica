import { AdminRequestError, adminRequest, postAdmin, runAdminPages } from "./scalable-admin-client";
import type { CertificationStatus, ImportDestination, ScalableContext } from "./scalable-import-model";
import type { ValidationIssue } from "@/lib/validation/import-schema";
import { incrementalIt } from "@/lib/strings/incremental-it";

type Proof = { token: string; incoming: number; warnings: ValidationIssue[]; publishable?: boolean };
type CopyCheckpoint = { revisionId: string; step: number; state: "copying" | "complete" };
type AppendIntent = {
  groupId: string; revisionId: string; generation: number; activeRevisionId: string | null;
  operationId: string; origin: "paste" | "file"; raw: string;
};

export type JsonImportJob = {
  raw: string;
  origin: "paste" | "file";
  groupId: string;
  operationId: string;
  destination?: ImportDestination;
  copy?: CopyCheckpoint;
  preparationId?: string;
  draft?: ScalableContext;
  intent?: AppendIntent;
  proof?: Proof;
  saveUncertain?: boolean;
  receipt?: { revisionId: string; inserted: number; groupId?: string };
  saved?: ImportDestination;
  certification?: CertificationStatus;
};

export const readDestination = (groupId: string) => adminRequest<ImportDestination>("import-destination", { groupId });

const isUncertain = (error: unknown) => error instanceof AdminRequestError && (error.status === 0 || error.status >= 500);

async function replayOnce<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (!isUncertain(error)) throw error;
    return operation();
  }
}

async function save<T>(job: JsonImportJob, operation: () => Promise<T>): Promise<T> {
  try {
    const result = await replayOnce(async () => {
      try { return await operation(); }
      catch (error) { if (isUncertain(error)) job.saveUncertain = true; throw error; }
    });
    job.saveUncertain = false;
    return result;
  } catch (error) {
    if (job.saveUncertain && error instanceof AdminRequestError && error.status === 409) {
      throw new AdminRequestError("Il salvataggio non è ancora confermato. Controlla la bozza prima di scegliere un altro file.", 409);
    }
    throw error;
  }
}

async function prepareDraft(job: JsonImportJob, initial: ScalableContext) {
  if (!initial.transportEnabled) throw new AdminRequestError("L’importazione per questo gruppo non è disponibile.", 409);
  if (job.draft) return job.draft;
  if (initial.status === "draft" && initial.copyState === "complete") {
    job.draft = initial;
    return initial;
  }
  job.preparationId ??= crypto.randomUUID();
  if (initial.status === "draft" && initial.backend === "legacy") {
    job.draft = await replayOnce(() => adminRequest<ScalableContext>("adopt", {
      revisionId: initial.revisionId, generation: initial.generation, activeRevisionId: initial.activeRevisionId, operationId: job.preparationId,
    }));
    return job.draft;
  }
  if (!job.copy) {
    job.copy = initial.status === "draft" && initial.step !== null
      ? { revisionId: initial.revisionId, step: initial.step, state: "copying" }
      : await replayOnce(() => adminRequest<CopyCheckpoint>("begin", {
        groupId: initial.groupId, sourceId: initial.revisionId, activeRevisionId: initial.activeRevisionId, operationId: job.preparationId,
      }));
  }
  const { revisionId, step, state } = job.copy;
  if (state !== "complete") {
    const completed = await runAdminPages(step,
      nextStep => replayOnce(() => adminRequest<CopyCheckpoint>("copy", { revisionId, step: nextStep })),
      checkpoint => { job.copy = checkpoint; }, checkpoint => checkpoint.state === "complete", () => false);
    if (!completed) throw new AdminRequestError("La preparazione è in pausa. Riprendi l’importazione per continuare.", 409);
  }
  const draft = await adminRequest<ScalableContext>("context", { revisionId });
  if (draft.status !== "draft" || draft.activeRevisionId !== initial.activeRevisionId || draft.copyState !== "complete") {
    throw new AdminRequestError(incrementalIt.conflict, 409);
  }
  job.draft = draft;
  return draft;
}

async function appendNative(job: JsonImportJob, initial: ScalableContext) {
  const draft = await prepareDraft(job, initial);
  if (draft.generation === null) throw new AdminRequestError(incrementalIt.conflict, 409);
  job.intent ??= { groupId: job.groupId, revisionId: draft.revisionId, generation: draft.generation,
    activeRevisionId: draft.activeRevisionId, operationId: job.operationId, origin: job.origin, raw: job.raw };
  job.proof ??= await adminRequest<Proof>("append-proof", job.intent);
  const result = await save(job, () => adminRequest<{ revisionId: string; inserted: number }>("confirm", { intent: job.intent, token: job.proof!.token }));
  return { ...result, groupId: draft.groupId };
}

async function appendLegacy(job: JsonImportJob) {
  const url = `/api/admin/editions/${job.groupId}/incremental`;
  const headers = { "x-import-source": job.origin };
  job.proof ??= await postAdmin<Proof>(url, job.raw, { ...headers, "x-import-operation": "proof" });
  const result = await save(job, () => postAdmin<{ id: string; inserted: number }>(url, job.raw, {
    ...headers, "x-import-operation": "confirm", "x-import-token": job.proof!.token,
  }));
  return { revisionId: result.id, inserted: result.inserted, groupId: job.groupId };
}

async function createGroup(job: JsonImportJob) {
  const url = "/api/admin/import";
  const headers = { "x-import-action": "new-edition", "x-import-source": job.origin };
  job.proof ??= await postAdmin<Proof>(url, job.raw, { ...headers, "x-import-preview": "proof" });
  const result = await save(job, () => postAdmin<{ id: string }>(url, job.raw, {
    ...headers, "x-import-preview-token": job.proof!.token, ...(job.saveUncertain ? { "x-import-recover": "1" } : {}),
  }));
  return { revisionId: result.id, inserted: job.proof.incoming };
}

export async function persistJsonImport(job: JsonImportJob) {
  if (!job.receipt) {
    if (job.groupId) {
      job.destination ??= await adminRequest<ImportDestination>("upload-check", { groupId: job.groupId, raw: job.raw });
      job.receipt = job.destination.native ? await appendNative(job, job.destination.native) : await appendLegacy(job);
    } else job.receipt = await createGroup(job);
  }
  const { revisionId, inserted } = job.receipt;
  const groupId = job.receipt.groupId ?? (await adminRequest<{ groupId: string }>("import-group", { revisionId })).groupId;
  job.receipt.groupId = groupId;
  const saved = await readDestination(groupId);
  if (!saved.draft || saved.draft.id !== revisionId || saved.draft.count === null) {
    throw new AdminRequestError("Il lotto è stato salvato. La bozza è cambiata nel frattempo: riapri il gruppo per vedere lo stato attuale.", 409);
  }
  job.saved = saved;
  return { destination: saved, inserted };
}

export async function checkSavedCoverage(job: JsonImportJob) {
  const native = job.saved?.native;
  if (!native || native.status !== "draft" || native.revisionId !== job.saved?.draft?.id || native.generation === null) return;
  const { revisionId, generation, activeRevisionId } = native;
  const complete = await runAdminPages(job.certification?.step ?? -1,
    () => replayOnce(() => adminRequest<CertificationStatus>("certify", { revisionId, generation, activeRevisionId })),
    status => {
      if (status.revisionId !== revisionId || status.generation !== generation) throw new AdminRequestError(incrementalIt.conflict, 409);
      job.certification = status;
    }, status => status.status !== "running", () => false);
  if (!complete) throw new AdminRequestError("La verifica è in pausa. Puoi riprenderla senza ricaricare il file.", 409);
  return job.certification;
}
