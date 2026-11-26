import { z } from "zod";
import { accountIt } from "@/lib/strings/account-it";

export const learnerCredentials = z.object({
  email: z.email({ error: accountIt.invalidEmail }).max(254, accountIt.invalidEmail),
  password: z.string().min(1, accountIt.invalid).max(1024, accountIt.invalid),
}).strict();
export const registrationInput = learnerCredentials.extend({
  password: z.string().min(12, accountIt.invalidPassword).max(72, accountIt.invalidPassword)
    .refine(value => new TextEncoder().encode(value).length <= 72, accountIt.invalidPassword),
  confirmation: z.string().max(1024, accountIt.mismatch),
}).strict().refine(value => value.password === value.confirmation, {
  path: ["confirmation"], message: accountIt.mismatch,
});

export const resetPasswordInput = z.object({
  password: z.string().min(12, accountIt.invalidPassword).max(72, accountIt.invalidPassword)
    .refine(value => new TextEncoder().encode(value).length <= 72, accountIt.invalidPassword),
  confirmation: z.string().max(1024, accountIt.mismatch),
}).strict().refine(value => value.password === value.confirmation, { path: ["confirmation"], message: accountIt.mismatch });
