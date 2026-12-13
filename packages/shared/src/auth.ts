import { z } from "zod";

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 50;

/** Letters and numbers only. Uniqueness is case-insensitive (enforced server-side). */
export const usernameSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN, `Username must be at least ${USERNAME_MIN} characters`)
  .max(USERNAME_MAX, `Username must be at most ${USERNAME_MAX} characters`)
  .regex(/^[A-Za-z0-9]+$/, "Username may only contain letters and numbers");

/** Letters, numbers and symbols allowed. */
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters`)
  .max(PASSWORD_MAX, `Password must be at most ${PASSWORD_MAX} characters`);

export const roleSchema = z.enum(["admin", "user"]);
export type Role = z.infer<typeof roleSchema>;

export const userSchema = z.object({
  id: z.string(),
  username: z.string(),
  role: roleSchema,
  createdAt: z.iso.datetime(),
});
export type User = z.infer<typeof userSchema>;

export const registerRequestSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

/** Login only checks presence; the rules are enforced at registration. */
export const loginRequestSchema = z.object({
  username: z.string().trim().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const authUserResponseSchema = z.object({ user: userSchema });
export type AuthUserResponse = z.infer<typeof authUserResponseSchema>;

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: passwordSchema,
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export const deviceTypeSchema = z.enum(["desktop", "phone", "tablet"]);
export type DeviceType = z.infer<typeof deviceTypeSchema>;

/** One login of your own. Unknown parts of its device are null. */
export const sessionSchema = z.object({
  id: z.string(),
  /** The login making this request. */
  current: z.boolean(),
  browser: z.string().nullable(),
  /** "iPhone", "iPad", or else the operating system. */
  platform: z.string().nullable(),
  deviceType: deviceTypeSchema.nullable(),
  ipAddress: z.string().nullable(),
  createdAt: z.iso.datetime(),
  /** Only accurate to a day. */
  lastUsedAt: z.iso.datetime(),
});
export type Session = z.infer<typeof sessionSchema>;

export const sessionListResponseSchema = z.object({
  sessions: z.array(sessionSchema),
});
export type SessionListResponse = z.infer<typeof sessionListResponseSchema>;

// Admin
export const createUserRequestSchema = registerRequestSchema;
export type CreateUserRequest = z.infer<typeof createUserRequestSchema>;

export const resetPasswordRequestSchema = z.object({
  newPassword: passwordSchema,
});
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;

export const adminUserSchema = userSchema.extend({
  /** Every project they own, the trashed ones included. */
  projectCount: z.number().int(),
  trashedProjectCount: z.number().int(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const usersListResponseSchema = z.object({
  users: z.array(adminUserSchema),
});
export type UsersListResponse = z.infer<typeof usersListResponseSchema>;
