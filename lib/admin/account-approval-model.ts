import { z } from "zod";
export const approvalStatus = z.enum(["pending", "approved", "rejected", "suspended"]);
export type ApprovalStatus = z.infer<typeof approvalStatus>;
const version = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/);
export const studentSchema = z.object({ id: z.uuid(), email: z.string(), approval_status: approvalStatus,
  email_verified: z.boolean(), created_at: version, updated_at: version }).strict();
export type StudentAccount = z.infer<typeof studentSchema>;
export const approvalInput = z.object({ expectedStatus: approvalStatus, version,
  status: z.enum(["approved", "rejected", "suspended"]) }).strict();
export const approvalQuery = z.object({ status: approvalStatus.default("pending"), after: z.uuid().optional() }).strict();
export const eventSchema = z.object({ id: z.uuid(), applicant_id: z.uuid(), actor_id: z.uuid(),
  previous_status: approvalStatus, new_status: approvalStatus, created_at: version }).strict();
export type ApprovalEvent = z.infer<typeof eventSchema>;
export const studentPageSchema = z.object({ students: z.array(studentSchema).max(20), next: z.uuid().nullable(), events: z.array(eventSchema).max(30) }).strict();
export type StudentPage = z.infer<typeof studentPageSchema>;
// Presentation only; the authoritative transition policy is enforced in SQL.
export function studentActions(student: StudentAccount): ("approved" | "rejected" | "suspended")[] {
  if (student.approval_status === "pending") return student.email_verified ? ["approved", "rejected"] : ["rejected"];
  if (student.approval_status === "approved") return ["suspended"];
  if (student.approval_status === "suspended" && student.email_verified) return ["approved"];
  return [];
}
