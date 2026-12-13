import { vi } from "vitest";

/** Fake XMLHttpRequest that answers each send() from a queue. */
export function mockXhr(
  responses: ({ status: number; body?: unknown } | "network-error")[],
) {
  // "METHOD /path" of each send. Their headers ride along, non-enumerable so
  // that comparing `sent` with a list of requests still works.
  const headers: Record<string, string>[] = [];
  const sent = Object.defineProperty([] as string[], "headers", {
    value: headers,
  }) as string[] & { headers: typeof headers };
  class FakeXhr {
    status = 0;
    responseText = "";
    withCredentials = false;
    upload = { addEventListener: () => {} };
    private listeners = new Map<string, () => void>();
    private url = "";
    private method = "";
    private headers: Record<string, string> = {};
    open(method: string, url: string) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    addEventListener(type: string, fn: () => void) {
      this.listeners.set(type, fn);
    }
    send() {
      sent.push(`${this.method} ${this.url}`);
      headers.push(this.headers);
      const next = responses.shift() ?? "network-error";
      queueMicrotask(() => {
        if (next === "network-error") return this.listeners.get("error")?.();
        this.status = next.status;
        this.responseText =
          next.body === undefined ? "" : JSON.stringify(next.body);
        this.listeners.get("load")?.();
      });
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}
