import { readdir, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  createTestContext,
  registerAgent,
  type TestContext,
} from "../../test/helpers";
import { binaryStl } from "../../test/fixtures";

let ctx: TestContext;
let server: http.Server;

beforeEach(async () => {
  ctx = await createTestContext();
  server = ctx.app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await ctx.cleanup();
});

it("survives a client dropping an upload partway through", async () => {
  await registerAgent(ctx.app, "Nic");
  const login = await fetch(
    `http://localhost:${(server.address() as AddressInfo).port}/api/auth/login`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "Nic", password: "password1" }),
    },
  );
  const cookies = login.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0]);
  const { port } = server.address() as AddressInfo;
  const boundary = "----abort";

  const done = new Promise<void>((resolve) => {
    const req = http.request({
      port,
      method: "POST",
      path: "/api/projects",
      headers: {
        Cookie: cookies.join("; "),
        "Content-Type": `multipart/form-data; boundary=${boundary}`,
        "Content-Length": 10_000_000,
      },
    });
    req.on("error", () => resolve());
    req.on("close", () => resolve());
    req.write(
      `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="big.stl"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    );
    req.write(Buffer.alloc(256 * 1024));
    // Drop the connection once the server has started writing the file.
    setTimeout(() => req.destroy(), 200);
  });
  await done;
  await new Promise((resolve) => setTimeout(resolve, 200));

  // Still serving requests (an unhandled rejection would also fail the test).
  const res = await fetch(`http://localhost:${port}/api/health`);
  expect(res.status).toBe(200);
  const leftovers = await readdir(ctx.storage.uploadTempDir);
  expect(leftovers.length).toBeLessThanOrEqual(1);

  // Restarting wipes whatever an aborted upload left behind.
  await ctx.storage.init();
  expect(await readdir(path.join(ctx.storage.cacheDir, "uploads"))).toEqual([]);
});

it("turns away other people's uploads before receiving the file", async () => {
  const owner = await registerAgent(ctx.app, "Nic");
  const other = await registerAgent(ctx.app, "kid");
  const created = await owner.agent
    .post("/api/projects")
    .field(
      "data",
      JSON.stringify({ title: "Desk", categoryId: "uncategorized" }),
    )
    .attach("files", binaryStl(), "base.stl")
    .expect(201);
  const project = `/api/projects/${(created.body as { project: { id: string } }).project.id}`;
  // Anything that tried to store an upload would now fail with a 500.
  await rm(ctx.storage.uploadTempDir, { recursive: true });

  const uploads = [
    ["post", `${project}/sources`, "files"],
    ["post", `${project}/sources/any/versions`, "file"],
    ["post", `${project}/profiles`, "file"],
    ["post", `${project}/profiles/any/versions`, "file"],
    ["put", `${project}/profiles/any/versions/any/gcode`, "file"],
    ["post", `${project}/photos`, "file"],
  ] as const;
  for (const [method, url, field] of uploads) {
    const res = await other.agent[method](url).attach(
      field,
      binaryStl(),
      "base.stl",
    );
    expect(res.status, `${method} ${url}`).toBe(403);
  }
});
