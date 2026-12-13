import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { CLIENT_HEADER } from "@print-archive/shared";
import { calls, mockFetch } from "@/test/fetch-mock";
import { mockXhr } from "@/test/xhr-mock";
import { api, setSessionExpiredHandler } from "./api";

const okSchema = z.object({ ok: z.boolean() });

afterEach(() => {
  vi.unstubAllGlobals();
  setSessionExpiredHandler(null);
});

describe("api", () => {
  it("reports an ended session, without retrying", async () => {
    const onExpired = vi.fn();
    setSessionExpiredHandler(onExpired);
    const fetchMock = mockFetch({
      "GET /api/thing": () => ({
        status: 401,
        body: { error: { message: "Authentication required" } },
      }),
    });

    await expect(api.get("/api/thing", okSchema)).rejects.toMatchObject({
      status: 401,
    });
    expect(onExpired).toHaveBeenCalledOnce();
    expect(calls(fetchMock)).toEqual(["GET /api/thing"]);
  });

  it("doesn't treat a failed login as an ended session", async () => {
    const onExpired = vi.fn();
    setSessionExpiredHandler(onExpired);
    mockFetch({
      "POST /api/auth/login": () => ({
        status: 401,
        body: { error: { message: "Invalid username or password" } },
      }),
    });

    await expect(
      api.post("/api/auth/login", { username: "x", password: "y" }, okSchema),
    ).rejects.toMatchObject({ message: "Invalid username or password" });
    expect(onExpired).not.toHaveBeenCalled();
  });

  it("exposes field issues from validation errors", async () => {
    mockFetch({
      "POST /api/auth/register": () => ({
        status: 400,
        body: {
          error: {
            message: "Invalid request",
            issues: [{ path: "username", message: "Too short" }],
          },
        },
      }),
    });
    await expect(
      api.post("/api/auth/register", {}, okSchema),
    ).rejects.toMatchObject({
      issues: [{ path: "username", message: "Too short" }],
    });
  });
});

describe("the client header", () => {
  it("is sent with requests and uploads", async () => {
    const fetchMock = mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: {} } }),
      "POST /api/thing": () => ({ status: 204 }),
    });
    const sent = mockXhr([{ status: 201, body: { ok: true } }]);

    await api.postEmpty("/api/thing");
    await api.upload("/api/projects", new FormData(), okSchema);

    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.headers).toMatchObject({ [CLIENT_HEADER]: "1" });
    }
    expect(sent.headers).toHaveLength(1);
    expect(sent.headers[0]).toMatchObject({ [CLIENT_HEADER]: "1" });
  });
});

describe("api.upload", () => {
  const signedIn = () => ({ status: 200, body: { user: {} } });

  it("checks the session, then sends the file", async () => {
    const fetchMock = mockFetch({ "GET /api/auth/me": signedIn });
    const sent = mockXhr([{ status: 201, body: { ok: true } }]);

    await expect(
      api.upload("/api/projects", new FormData(), okSchema),
    ).resolves.toEqual({ ok: true });
    expect(calls(fetchMock)).toEqual(["GET /api/auth/me"]);
    expect(sent).toEqual(["POST /api/projects"]);
  });

  it("does not upload when the session has ended", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({
        status: 401,
        body: { error: { message: "Authentication required" } },
      }),
    });
    const sent = mockXhr([]);
    await expect(
      api.upload("/api/projects", new FormData(), okSchema),
    ).rejects.toMatchObject({
      status: 401,
      message: "Your session expired. Log in again.",
    });
    expect(sent).toEqual([]);
  });

  it("never sends a file twice after a dropped connection", async () => {
    mockFetch({ "GET /api/auth/me": signedIn });
    const sent = mockXhr([
      "network-error",
      { status: 201, body: { ok: true } },
    ]);
    await expect(
      api.upload("/api/projects", new FormData(), okSchema),
    ).rejects.toMatchObject({
      message: "Upload failed. Check your connection.",
    });
    expect(sent).toHaveLength(1);
  });

  it("reports a session that ended while the file was being sent", async () => {
    const onExpired = vi.fn();
    setSessionExpiredHandler(onExpired);
    mockFetch({ "GET /api/auth/me": signedIn });
    mockXhr([
      { status: 401, body: { error: { message: "Authentication required" } } },
    ]);
    await expect(
      api.upload("/api/projects", new FormData(), okSchema),
    ).rejects.toMatchObject({ status: 401 });
    expect(onExpired).toHaveBeenCalledOnce();
  });
});
