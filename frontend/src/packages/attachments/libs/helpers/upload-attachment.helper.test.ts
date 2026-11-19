import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadAttachment } from "./upload-attachment.helper";

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const ATTACHMENT = {
  id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  kind: "file",
  name: "report.pdf",
  size: 3,
  contentType: "application/octet-stream",
  width: null,
  height: null,
};

type Listener = (event?: unknown) => void;

class FakeXhr {
  public static last: FakeXhr;
  public status = 0;
  public responseText = "";
  public method = "";
  public url = "";
  public headers: Record<string, string> = {};
  public sent: unknown = null;
  public aborted = false;
  public upload = {
    listeners: {} as Record<string, Listener>,
    addEventListener: (name: string, listener: Listener): void => {
      this.upload.listeners[name] = listener;
    },
  };
  public listeners: Record<string, Listener> = {};
  public responseHeaders: Record<string, string> = {};

  public constructor() {
    FakeXhr.last = this;
  }

  public open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  public setRequestHeader(name: string, value: string): void {
    this.headers[name] = value;
  }

  public addEventListener(name: string, listener: Listener): void {
    this.listeners[name] = listener;
  }

  public getResponseHeader(name: string): null | string {
    return this.responseHeaders[name.toLowerCase()] ?? null;
  }

  public send(body: unknown): void {
    this.sent = body;
  }

  public abort(): void {
    this.aborted = true;
    this.listeners["abort"]?.();
  }

  public answer(status: number, body: unknown): void {
    this.status = status;
    this.responseText = typeof body === "string" ? body : JSON.stringify(body);
    this.listeners["load"]?.();
  }
}

const file = new File(["abc"], "my report ü.pdf");

afterEach(() => {
  vi.unstubAllGlobals();
});

const start = (
  options: Partial<Parameters<typeof uploadAttachment>[0]> = {},
): ReturnType<typeof uploadAttachment> => {
  vi.stubGlobal("XMLHttpRequest", FakeXhr);

  return uploadAttachment({ documentId: DOCUMENT_ID, file, ...options });
};

describe("uploadAttachment", () => {
  it("posts the file itself to the bridge with the encoded name and reports progress", async () => {
    const onProgress = vi.fn();
    const pending = start({ onProgress });
    const xhr = FakeXhr.last;

    xhr.upload.listeners["progress"]?.({
      lengthComputable: true,
      loaded: 1,
      total: 3,
    });
    xhr.upload.listeners["progress"]?.({
      lengthComputable: false,
      loaded: 2,
      total: 0,
    });
    xhr.answer(201, ATTACHMENT);

    expect(xhr.method).toBe("POST");
    expect(xhr.url).toBe(`/api/documents/${DOCUMENT_ID}/attachments`);
    expect(xhr.sent).toBe(file);
    expect(xhr.headers).toEqual({
      "X-Attachment-Name": encodeURIComponent("my report ü.pdf"),
    });
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith({ loaded: 1, total: 3 });
    expect(await pending).toEqual({
      status: "created",
      attachment: ATTACHMENT,
    });
  });

  it("maps a coded refusal to its reason and code", async () => {
    const pending = start();

    FakeXhr.last.answer(413, { code: "file-too-large", message: "Too big" });

    expect(await pending).toEqual({
      status: "error",
      reason: "refused",
      code: "file-too-large",
      message: "Too big",
    });
  });

  it("maps the codeless statuses", async () => {
    const cases: [number, string][] = [
      [401, "unauthorized"],
      [403, "forbidden"],
      [404, "not-found"],
      [429, "rate-limited"],
      [411, "invalid"],
      [502, "error"],
    ];

    for (const [status, reason] of cases) {
      const pending = start();

      FakeXhr.last.answer(status, { message: "x" });

      expect(await pending).toMatchObject({ status: "error", reason });
    }
  });

  it("carries a 429's whole-number Retry-After", async () => {
    const pending = start();

    FakeXhr.last.responseHeaders["retry-after"] = "2";
    FakeXhr.last.answer(429, { message: "Slow down" });

    expect(await pending).toMatchObject({
      status: "error",
      reason: "rate-limited",
      retryAfterSeconds: 2,
    });

    const odd = start();

    FakeXhr.last.responseHeaders["retry-after"] = "Wed, 21 Oct 2026";
    FakeXhr.last.answer(429, { message: "Slow down" });

    expect(await odd).not.toHaveProperty("retryAfterSeconds");
  });

  it("does not take a 201 that is no attachment for a created file", async () => {
    const pending = start();

    FakeXhr.last.answer(201, { id: "nope" });

    expect(await pending).toMatchObject({ status: "error", reason: "error" });
  });

  it("copes with an answer that is not JSON", async () => {
    const pending = start();

    FakeXhr.last.answer(502, "<html>");

    expect(await pending).toMatchObject({ status: "error", reason: "error" });
  });

  it("is unreachable when the network fails", async () => {
    const pending = start();

    FakeXhr.last.listeners["error"]?.();

    expect(await pending).toMatchObject({
      status: "error",
      reason: "unreachable",
    });
  });

  it("aborts the request when the signal fires", async () => {
    const controller = new AbortController();
    const pending = start({ signal: controller.signal });

    controller.abort();

    expect(FakeXhr.last.aborted).toBe(true);
    expect(await pending).toEqual({ status: "aborted" });
  });

  it("sends nothing when the signal is already aborted", async () => {
    const pending = start({ signal: AbortSignal.abort() });

    expect(await pending).toEqual({ status: "aborted" });
  });
});
