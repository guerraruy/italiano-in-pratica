// Server configuration: requests cannot choose limits, windows or bucket names.
export const abuseLimits = {
  local: [[10000, 60], [100000, 3600]],
  signup: [[10, 60], [30, 3600]],
  recovery: [[5, 60], [15, 3600]],
  login: [[30, 60], [120, 3600]],
  erase: [[10, 60], [30, 3600]],
  start: [[120, 60], [600, 600]],
  study: [[120, 60], [600, 600]],
  submit: [[120, 60], [600, 600]],
  admin: [[60, 10]],
  adminUser: [[30, 10]],
  session: [[60, 600]],
  attempt: [[12, 600]],
  user: [[60, 60], [300, 3600]],
} as const;
export type AbuseOperation = "signup" | "recovery" | "login" | "erase" | "start" | "submit" | "study" | "admin";
