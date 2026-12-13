import { vi } from "vitest";

export type Handler = (
  init: RequestInit | undefined,
) =>
  | { status: number; body?: unknown }
  | Promise<{ status: number; body?: unknown }>;

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

/**
 * Minimal fetch stub keyed by "METHOD /path". Unknown routes return 404.
 * Returns the mock so tests can inspect calls.
 */
export function mockFetch(routes: Record<string, Handler>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    const key = `${init?.method ?? "GET"} ${url}`;
    const handler = routes[key];
    const { status, body } = handler
      ? await handler(init)
      : { status: 404, body: { error: { message: "not mocked" } } };
    return new Response(
      status === 204 || body === undefined ? null : JSON.stringify(body),
      { status, headers: { "Content-Type": "application/json" } },
    );
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

export function calls(fn: ReturnType<typeof mockFetch>): string[] {
  return fn.mock.calls.map(
    ([input, init]) => `${init?.method ?? "GET"} ${urlOf(input)}`,
  );
}

/** Users as the admin list returns them. */
export const withProjectCount = <T extends object>(
  user: T,
  projectCount = 0,
) => ({
  ...user,
  projectCount,
  trashedProjectCount: 0,
});

export const adminUser = {
  id: "u1",
  username: "Nic",
  role: "admin" as const,
  createdAt: "2026-12-11T00:00:00.000Z",
};

export const memberUser = {
  id: "u2",
  username: "partner",
  role: "user" as const,
  createdAt: "2026-12-11T00:00:00.000Z",
};
