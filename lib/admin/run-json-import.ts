import { AdminRequestError, adminRequest, postAdmin, runAdminPages } from "./scalable-admin-client";
import type { CertificationStatus, ImportDestination, ScalableContext } from "./scalable-import-model";
import type { ValidationIssue } from "@/lib/validation/import-schema";
import { incrementalIt } from "@/lib/strings/incremental-it";

type Proof = { token: string; incoming: number; warnings: ValidationIssue[]; publishable?: boolean; recoveryToken?: string };
type CopyCheckpoint = { revisionId: string; step: number; state: "copying" | "complete" };
type AppendIntent = {
  groupId: string; revisionId: string; generation: number; activeRevisionId: string | null;
  operationId: string; origin: "paste" | "file"; raw: string;
};

export type JsonImportReceipt = { revisionId: string; inserted: number; groupId?: string; total?: number; generation?: number };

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
  renewProof?: boolean;
  saveUncertain?: boolean;
  receipt?: JsonImportReceipt;
  saved?: ImportDestination;
  certification?: CertificationStatus;
};

export const readDestination = (groupId: string, signal?: AbortSignal) =>
  adminRequest<ImportDestination>("import-destination", { groupId }, undefined, signal);

function importTransport(signal?: AbortSignal) {
  return {
    request: <T>(operation: string, input: unknown) => adminRequest<T>(operation, input, undefined, signal),
    post: <T>(url: string, body: string, headers: Record<string, string>) => postAdmin<T>(url, body, headers, undefined, signal),
    stopped: () => signal?.aborted === true,
  };
}
type ImportTransport = ReturnType<typeof importTransport>;

const isUncertain = (error: unknown) => error instanceof AdminRequestError && (error.status === 0 || error.status >= 500);

async function replayOnce<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (!isUncertain(error)) throw error;
    return operation();
  }
}

async function save<T>(job: JsonImportJob, operation: () => Promise<T>): Promise<T> {
  const result = await replayOnce(async () => {
    try { return await operation(); }
    catch (error) { if (isUncertain(error)) job.saveUncertain = true; throw error; }
  });
  job.saveUncertain = false;
  return result;
}

async function prepareDraft(job: JsonImportJob, initial: ScalableContext, { request, stopped }: ImportTransport) {
  if (!initial.transportEnabled) throw new AdminRequestError("L’importazione per questo gruppo non è disponibile.", 409);
  if (job.draft) return job.draft;
  if (initial.status === "draft" && initial.copyState === "complete") {
    job.draft = initial;
    return initial;
  }
  job.preparationId ??= crypto.randomUUID();
  if (initial.status === "draft" && initial.backend === "legacy") {
    job.draft = await replayOnce(() => request<ScalableContext>("adopt", {
      revisionId: initial.revisionId, generation: initial.generation, activeRevisionId: initial.activeRevisionId, operationId: job.preparationId,
    }));
    return job.draft;
  }
  if (!job.copy) {
    job.copy = initial.status === "draft" && initial.step !== null
      ? { revisionId: initial.revisionId, step: initial.step, state: "copying" }
      : await replayOnce(() => request<CopyCheckpoint>("begin", {
        groupId: initial.groupId, sourceId: initial.revisionId, activeRevisionId: initial.activeRevisionId, operationId: job.preparationId,
      }));
  }
  const { revisionId, step, state } = job.copy;
  if (state !== "complete") {
    const completed = await runAdminPages(step,
      nextStep => replayOnce(() => request<CopyCheckpoint>("copy", { revisionId, step: nextStep })),
      checkpoint => { job.copy = checkpoint; }, checkpoint => checkpoint.state === "complete", stopped);
    if (!completed) throw new AdminRequestError("La preparazione è in pausa. Riprendi l’importazione per continuare.", 409);
  }
  const draft = await request<ScalableContext>("context", { revisionId });
  if (draft.status !== "draft" || draft.activeRevisionId !== initial.activeRevisionId || draft.copyState !== "complete") {
    throw new AdminRequestError(incrementalIt.conflict, 409);
  }
  job.draft = draft;
  return draft;
}

async function appendNative(job: JsonImportJob, initial: ScalableContext, transport: ImportTransport): Promise<JsonImportReceipt> {
  const { request } = transport;
  const draft = await prepareDraft(job, initial, transport);
  if (draft.generation === null) throw new AdminRequestError(incrementalIt.conflict, 409);
  job.intent ??= { groupId: job.groupId, revisionId: draft.revisionId, generation: draft.generation,
    activeRevisionId: draft.activeRevisionId, operationId: job.operationId, origin: job.origin, raw: job.raw };
  job.proof ??= await request<Proof>("append-proof", job.intent);
  const confirm = () => save(job, () => request<JsonImportReceipt>("confirm", { intent: job.intent, token: job.proof!.token }));
  const receipt = (result: JsonImportReceipt) => ({
    ...result, groupId: draft.groupId, total: draft.questionCount == null ? undefined : draft.questionCount + result.inserted,
  });
  if (!job.renewProof) {
    try { return receipt(await confirm()); }
    catch (error) {
      if (!(error instanceof AdminRequestError) || error.code !== "preview-expired") throw error;
      job.renewProof = true;
    }
  }
  // The server checks the original receipt before renewing a signed proof.
  const renewed = await request<Proof | JsonImportReceipt>("confirm", { intent: job.intent, token: job.proof.token, renew: true });
  job.renewProof = false;
  if ("revisionId" in renewed) {
    job.saveUncertain = false;
    return receipt(renewed);
  }
  job.proof = renewed;
  return receipt(await confirm());
}

async function appendLegacy(job: JsonImportJob, { post }: ImportTransport): Promise<JsonImportReceipt> {
  const url = `/api/admin/editions/${job.groupId}/incremental`;
  const headers = { "x-import-source": job.origin };
  job.proof ??= await post<Proof>(url, job.raw, { ...headers, "x-import-operation": "proof" });
  const result = await save(job, async () => {
    if (job.saveUncertain && job.proof?.recoveryToken) {
      const { receipt } = await post<{ receipt: { id: string; inserted: number; total?: number } | null }>(url, job.raw, {
        ...headers, "x-import-operation": "receipt", "x-import-recovery-token": job.proof.recoveryToken,
      });
      if (receipt) return receipt;
    }
    return post<{ id: string; inserted: number; total?: number }>(url, job.raw, {
      ...headers, "x-import-operation": "confirm", "x-import-token": job.proof!.token,
    });
  });
  return { revisionId: result.id, inserted: result.inserted, groupId: job.groupId, total: result.total };
}

async function createGroup(job: JsonImportJob, { post }: ImportTransport): Promise<JsonImportReceipt> {
  const url = "/api/admin/import";
  const headers = { "x-import-action": "new-edition", "x-import-source": job.origin };
  const prepare = () => post<Proof>(url, job.raw, { ...headers, "x-import-preview": "proof" });
  const confirm = () => save(job, () => post<{ id: string }>(url, job.raw, {
    ...headers, "x-import-preview-token": job.proof!.token, ...(job.saveUncertain ? { "x-import-recover": "1" } : {}),
  }));
  job.proof ??= await prepare();
  let result;
  try { result = await confirm(); }
  catch (error) {
    if (!(error instanceof AdminRequestError) || error.code !== "preview-expired") throw error;
    job.proof = undefined;
    job.proof = await prepare();
    result = await confirm();
  }
  return { revisionId: result.id, inserted: job.proof.incoming, total: job.proof.incoming };
}

export async function persistJsonImport(job: JsonImportJob, signal?: AbortSignal) {
  const transport = importTransport(signal);
  if (!job.receipt) {
    if (job.groupId) {
      job.destination ??= await transport.request<ImportDestination>("upload-check", { groupId: job.groupId, raw: job.raw });
      job.receipt = job.destination.native ? await appendNative(job, job.destination.native, transport) : await appendLegacy(job, transport);
    } else job.receipt = await createGroup(job, transport);
  }
  const { revisionId, inserted } = job.receipt;
  const groupId = job.receipt.groupId ?? (await transport.request<{ groupId: string }>("import-group", { revisionId })).groupId;
  job.receipt.groupId = groupId;
  const saved = job.saved ?? await readDestination(groupId, signal);
  if (!saved.draft || saved.draft.id !== revisionId || saved.draft.count === null) {
    throw new AdminRequestError("Il lotto è stato salvato. La bozza è cambiata nel frattempo: riapri il gruppo per vedere lo stato attuale.", 409);
  }
  job.saved = saved;
  return { destination: saved, inserted };
}

export async function checkSavedCoverage(job: JsonImportJob, signal?: AbortSignal) {
  const native = job.saved?.native;
  if (!native || native.status !== "draft" || native.revisionId !== job.saved?.draft?.id || native.generation === null) return;
  const { revisionId, generation, activeRevisionId } = native;
  if (job.receipt?.generation !== undefined && job.receipt.generation !== generation) throw new AdminRequestError(incrementalIt.conflict, 409);
  if (job.certification && job.certification.status !== "running") return job.certification;
  const { request, stopped } = importTransport(signal);
  const complete = await runAdminPages(job.certification?.step ?? -1,
    () => replayOnce(() => request<CertificationStatus>("certify", { revisionId, generation, activeRevisionId })),
    status => {
      if (status.revisionId !== revisionId || status.generation !== generation) throw new AdminRequestError(incrementalIt.conflict, 409);
      job.certification = status;
    }, status => status.status !== "running", stopped);
  if (!complete) throw new AdminRequestError("La verifica è in pausa. Puoi riprenderla senza ricaricare il file.", 409);
  return job.certification;
}
