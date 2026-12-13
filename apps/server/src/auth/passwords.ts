import { hash, verify } from "@node-rs/argon2";

// argon2id with the library defaults (19 MiB memory, 2 iterations, 1 lane),
// which match the OWASP baseline recommendation.

export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Burns roughly the same time as a real verification, so a login attempt for
 * an unknown username isn't measurably faster than a wrong password.
 */
export async function verifyDummyPassword(password: string): Promise<void> {
  dummyHash ??= hash("print-archive-timing-equalizer");
  await verifyPassword(await dummyHash, password);
}
