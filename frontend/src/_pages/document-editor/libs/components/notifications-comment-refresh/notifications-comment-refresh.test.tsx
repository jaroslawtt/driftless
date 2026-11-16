import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationsCommentRefresh } from "./notifications-comment-refresh";
import { listenForNotificationRefresh } from "~/libs/packages/notification-refresh/notification-refresh";

type Listener = (event: { type: "notice" | "resync" }) => void;

const save = vi.hoisted(() => ({
  listeners: new Set<Listener>(),
  unsubscribe: vi.fn(),
}));

vi.mock("../document-save-provider/document-save-provider", () => ({
  useDocumentSave: () => ({
    subscribeToComments: (listener: Listener) => {
      save.listeners.add(listener);

      return (): void => {
        save.listeners.delete(listener);
        save.unsubscribe();
      };
    },
  }),
}));

afterEach(() => {
  cleanup();
  save.listeners.clear();
  vi.clearAllMocks();
});

describe("NotificationsCommentRefresh", () => {
  it("asks the bell for a read on every comment notice and every sync", () => {
    const refresh = vi.fn();
    const stop = listenForNotificationRefresh(refresh);

    render(<NotificationsCommentRefresh />);
    expect(save.listeners.size).toBe(1);

    for (const listener of save.listeners) {
      listener({ type: "notice" });
      listener({ type: "resync" });
    }
    expect(refresh).toHaveBeenCalledTimes(2);
    stop();
  });

  it("stops listening when it unmounts", () => {
    const refresh = vi.fn();
    const stop = listenForNotificationRefresh(refresh);
    const view = render(<NotificationsCommentRefresh />);

    view.unmount();
    expect(save.unsubscribe).toHaveBeenCalledTimes(1);
    expect(save.listeners.size).toBe(0);
    expect(refresh).not.toHaveBeenCalled();
    stop();
  });
});
