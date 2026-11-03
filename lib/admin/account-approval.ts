import "server-only";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { approvalInput, approvalQuery, eventSchema, studentSchema, type StudentPage } from "./account-approval-model";
import { approvalIt as t } from "@/lib/strings/account-approval-it";
export class AccountApprovalError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); }
}
export async function listStudents(input: unknown): Promise<StudentPage> {
  const { client } = await requireAdmin();
  const parsed = approvalQuery.safeParse(input);
  if (!parsed.success) throw new AccountApprovalError(t.invalid);
  const { data, error } = await client.rpc("list_student_accounts", { filter_status: parsed.data.status, after_id: parsed.data.after ?? null });
  if (error) throw new AccountApprovalError(t.unavailable, error.code === "42501" ? 403 : 503);
  const students = z.array(studentSchema).max(21).safeParse(data);
  const audit = await client.from("account_approval_events").select("id,applicant_id,actor_id,previous_status,new_status,created_at").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(30);
  const events = z.array(eventSchema).max(30).safeParse(audit.data);
  if (!students.success || audit.error || !events.success) throw new AccountApprovalError(t.unavailable, 503);
  // Guard again after assembly; never return emails after observed revocation.
  await requireAdmin(client);
  return { students: students.data.slice(0, 20), next: students.data.length > 20 ? students.data[19].id : null, events: events.data };
}
export async function transitionStudent(id: string, input: unknown) {
  const { client } = await requireAdmin();
  const parsed = approvalInput.safeParse(input);
  if (!z.uuid().safeParse(id).success || !parsed.success) throw new AccountApprovalError(t.invalid);
  const { error } = await client.rpc("transition_student_account", { student_id: id,
    expected_status: parsed.data.expectedStatus, expected_version: parsed.data.version, desired_status: parsed.data.status });
  if (error) {
    if (error.code === "42501") throw new AccountApprovalError("Non hai i permessi per questa operazione.", 403);
    if (["P0002", "40001", "40P01", "55P03"].includes(error.code)) throw new AccountApprovalError(t.conflict, 409);
    if (error.code === "23514") throw new AccountApprovalError(t.ineligible, 409);
    throw new AccountApprovalError(t.uncertain, 503);
  }
  return { success: true as const };
}
