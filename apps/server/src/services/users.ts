import type { Role, User as UserDto } from "@print-archive/shared";
import type { Database } from "../db";
import type { User } from "../generated/prisma/client";
import { hashPassword } from "../auth/passwords";
import { HttpError } from "../middleware/error-handler";

export function usernameKey(username: string): string {
  return username.trim().toLowerCase();
}

export function toRole(role: User["role"]): Role {
  return role === "ADMIN" ? "admin" : "user";
}

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    username: user.username,
    role: toRole(user.role),
    createdAt: user.createdAt.toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

const USERNAME_TAKEN = () => new HttpError(409, "That username is taken");

/**
 * Creates a user. When `allowFirstAdmin` is set and no users exist yet, the
 * new user becomes the one and only admin. The count and insert share a
 * transaction so two simultaneous first registrations can't both win.
 */
export async function createUser(
  db: Database,
  input: { username: string; password: string },
  options: { allowFirstAdmin: boolean },
): Promise<User> {
  const passwordHash = await hashPassword(input.password);
  const username = input.username.trim();

  try {
    return await db.$transaction(async (tx) => {
      const isFirst = options.allowFirstAdmin && (await tx.user.count()) === 0;
      return tx.user.create({
        data: {
          username,
          usernameKey: usernameKey(username),
          passwordHash,
          role: isFirst ? "ADMIN" : "USER",
        },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw USERNAME_TAKEN();
    throw error;
  }
}

export async function findUserByUsername(
  db: Database,
  username: string,
): Promise<User | null> {
  return db.user.findUnique({ where: { usernameKey: usernameKey(username) } });
}

export async function requireUser(db: Database, id: string): Promise<User> {
  const user = await db.user.findUnique({ where: { id } });
  if (!user) throw new HttpError(404, "User not found");
  return user;
}

export async function setPassword(
  db: Database,
  userId: string,
  password: string,
): Promise<void> {
  await db.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(password) },
  });
}
