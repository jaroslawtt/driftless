import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
  type IMailer,
  InMemoryMailer,
  mailer,
  type MailMessage,
  NoSendMailer,
  selectMailer,
  SmtpMailer,
} from "./mailer";
import { notifyDetached } from "~/libs/helpers/helpers";

const ADDRESS = "secret-person@example.com";
const LINK = "http://localhost:3000/reset-password#token=SECRETTOKEN";
const message = {
  kind: "password-reset",
  subject: `Reset your password: ${LINK}`,
  text: `Open ${LINK}`,
  to: ADDRESS,
} satisfies MailMessage;

const from = "Driftless <no-reply@driftless.local>";

describe("mailer selection", () => {
  test("the test run uses the in-memory mailer", () => {
    expect(mailer).toBeInstanceOf(InMemoryMailer);
  });

  test("a test run ignores SMTP settings", () => {
    const selected = selectMailer({
      from,
      isTest: true,
      smtp: { host: "localhost", port: 1025 },
    });

    expect(selected).toBeInstanceOf(InMemoryMailer);
  });

  test("without SMTP_HOST nothing is sent", () => {
    expect(selectMailer({ from, isTest: false, smtp: null })).toBeInstanceOf(
      NoSendMailer,
    );
  });

  test("with SMTP_HOST the SMTP mailer is used", () => {
    const selected = selectMailer({
      from,
      isTest: false,
      smtp: { host: "localhost", port: 1025 },
    });

    expect(selected).toBeInstanceOf(SmtpMailer);
  });
});

describe("InMemoryMailer", () => {
  test("keeps messages for a test to read", async () => {
    const inbox = new InMemoryMailer();

    await inbox.send(message);

    expect(inbox.sent).toEqual([message]);
    expect(inbox.findByKind("password-reset")).toEqual([message]);
    expect(inbox.findByKind("account-deleted")).toEqual([]);

    inbox.clear();

    expect(inbox.sent).toEqual([]);
  });
});

describe("logs carry no address, link or text", () => {
  const spies: { mockRestore: () => void }[] = [];

  afterEach(() => {
    for (const spy of spies.splice(0)) {
      spy.mockRestore();
    }
  });

  const capture = (): string[] => {
    const lines: string[] = [];

    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      spies.push(
        spyOn(console, method).mockImplementation((...parts: unknown[]) => {
          lines.push(JSON.stringify(parts));
        }),
      );
    }

    return lines;
  };

  const expectClean = (lines: string[]): void => {
    const output = lines.join("\n");

    expect(output).not.toContain(ADDRESS);
    expect(output).not.toContain("SECRETTOKEN");
    expect(output).not.toContain("Reset your password");
    expect(output).not.toContain("Open ");
  };

  test("the no-send mailer logs the kind only", async () => {
    const lines = capture();

    await new NoSendMailer().send(message);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("password-reset");
    expectClean(lines);
  });

  test("the in-memory mailer logs nothing", async () => {
    const lines = capture();

    await new InMemoryMailer().send(message);

    expect(lines).toEqual([]);
  });

  test("a failed send through notifyDetached logs no address or link", async () => {
    const lines = capture();
    const failing: IMailer = {
      send: () => {
        return Promise.reject(
          new Error(`550 no such user ${ADDRESS} for ${LINK}`),
        );
      },
    };

    notifyDetached("mail failed", () => failing.send(message));
    await Bun.sleep(10);

    expect(lines).toHaveLength(1);
    expectClean(lines);
  });

  test("an SMTP mailer that cannot connect logs no address or link", async () => {
    const lines = capture();
    // Port 1 on loopback refuses at once.
    const smtp = new SmtpMailer({ host: "127.0.0.1", port: 1 }, from);

    notifyDetached("mail failed", () => smtp.send(message));
    await Bun.sleep(300);

    expect(lines).toHaveLength(1);
    expectClean(lines);
  });
});
