import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
// Глобаль indexedDB: без неё провайдер не читает store.
import "fake-indexeddb/auto";
import { type FC } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LocalChangesProvider,
  useHasLocalChanges,
} from "./local-changes-provider";
import {
  announceLocalCopiesChanged,
  announceSignedOut,
} from "~/libs/packages/local-copies/libs/packages/local-copy-notice/local-copy-notice";
import { readDocumentIdsWithLocalCopies } from "~/libs/packages/local-copies/local-copies";

// Провайдер пометок «Unsent changes» (ADR-0014, решение 9; тикет
// offline-resilience/05) при управляемом чтении store: сколько раз он
// читает, что делает с ответом, пришедшим после выхода, и с упавшим или
// опоздавшим чтением.

vi.mock(
  "~/libs/packages/local-copies/local-copies",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/libs/packages/local-copies/local-copies")
    >()),
    readDocumentIdsWithLocalCopies: vi.fn(),
  }),
);

const USER_ID = "user-id";
const READ_TIMEOUT = 1500;

type Reading = {
  resolve: (ids: null | Set<string>) => void;
};

// Каждое чтение store — отдельное обещание, которое тест выполняет сам.
const readings: Reading[] = [];

// Что видел пробник по каждому id за всё время: ложь после истины или
// истина там, где её быть не должно, ловится по истории, а не по
// конечному состоянию.
const history = new Map<string, boolean[]>();

const Probe: FC<{ id: string }> = ({ id }) => {
  const hasLocalChanges = useHasLocalChanges(id);

  history.set(id, [...(history.get(id) ?? []), hasLocalChanges]);

  return hasLocalChanges ? <span>{`mark ${id}`}</span> : null;
};

// После первой пометки id она ни разу не гасла (до неё в истории только
// первый рендер без пометки).
const expectNeverDropped = (id: string): void => {
  const seen = history.get(id) ?? [];
  const first = seen.indexOf(true);

  expect(first).toBeGreaterThanOrEqual(0);
  expect(seen.slice(first)).not.toContain(false);
};

const renderProvider = (): void => {
  render(
    <LocalChangesProvider userId={USER_ID}>
      <Probe id="a" />
      <Probe id="b" />
    </LocalChangesProvider>,
  );
};

const getReading = (index: number): Reading => {
  const reading = readings[index];

  if (reading === undefined) {
    throw new Error(`no reading ${index}`);
  }

  return reading;
};

const resolveReading = async (
  index: number,
  ids: null | Set<string>,
): Promise<void> => {
  await act(async () => {
    getReading(index).resolve(ids);
    await Promise.resolve();
  });
};

beforeEach(() => {
  readings.length = 0;
  history.clear();
  vi.mocked(readDocumentIdsWithLocalCopies).mockImplementation(() => {
    return new Promise<null | Set<string>>((resolve) => {
      readings.push({ resolve });
    });
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.mocked(readDocumentIdsWithLocalCopies).mockReset();
});

describe("LocalChangesProvider", () => {
  it("changed во время чтения даёт ровно одно чтение после него, сколько бы ни пришло", async () => {
    renderProvider();

    expect(readings).toHaveLength(1);

    act(() => {
      announceLocalCopiesChanged(USER_ID);
      announceLocalCopiesChanged(USER_ID);
      announceLocalCopiesChanged(USER_ID);
    });

    // Пока первое не закончилось, второе не начато.
    expect(readings).toHaveLength(1);

    await resolveReading(0, new Set(["a"]));
    await waitFor(() => {
      expect(readings).toHaveLength(2);
    });

    expect(screen.getByText("mark a")).toBeInTheDocument();

    await resolveReading(1, new Set());
    await waitFor(() => {
      expect(screen.queryByText("mark a")).toBeNull();
    });

    // Третьего чтения нет: сообщения кончились вместе со вторым.
    expect(readings).toHaveLength(2);
  });

  it("чтение, начатое до signed-out, отбрасывается: пометок нет ни на миг", async () => {
    renderProvider();
    expect(readings).toHaveLength(1);

    act(() => {
      announceSignedOut(USER_ID);
    });
    await resolveReading(0, new Set(["a"]));

    // Маркер: следующее чтение выполняется после отброшенного (чтения идут
    // по одному), так что его результат виден, когда первое уже разобрано.
    act(() => {
      announceLocalCopiesChanged(USER_ID);
    });
    await waitFor(() => {
      expect(readings).toHaveLength(2);
    });
    await resolveReading(1, new Set(["b"]));

    expect(await screen.findByText("mark b")).toBeInTheDocument();
    expect(history.get("a")).not.toContain(true);
    expect(screen.queryByText("mark a")).toBeNull();
  });

  it("signed-out снимает уже показанные пометки сразу, без чтения", async () => {
    renderProvider();
    await resolveReading(0, new Set(["a"]));
    expect(await screen.findByText("mark a")).toBeInTheDocument();

    act(() => {
      announceSignedOut(USER_ID);
    });

    expect(screen.queryByText("mark a")).toBeNull();
    expect(readings).toHaveLength(1);
  });

  it("упавшее повторное чтение оставляет прежние пометки", async () => {
    renderProvider();
    await resolveReading(0, new Set(["a"]));
    expect(await screen.findByText("mark a")).toBeInTheDocument();

    act(() => {
      announceLocalCopiesChanged(USER_ID);
    });
    await waitFor(() => {
      expect(readings).toHaveLength(2);
    });
    // Хранилище не прочиталось.
    await resolveReading(1, null);

    // Маркер: чтение после упавшего добавляет «b» к оставшемуся «a».
    act(() => {
      announceLocalCopiesChanged(USER_ID);
    });
    await waitFor(() => {
      expect(readings).toHaveLength(3);
    });
    await resolveReading(2, new Set(["a", "b"]));

    expect(await screen.findByText("mark b")).toBeInTheDocument();
    // «a» не гасла между чтениями.
    expectNeverDropped("a");
  });

  it("опоздавшее повторное чтение оставляет прежние пометки, и следующее не ждёт его", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    renderProvider();
    await resolveReading(0, new Set(["a"]));
    expect(screen.getByText("mark a")).toBeInTheDocument();

    act(() => {
      announceLocalCopiesChanged(USER_ID);
    });

    expect(readings).toHaveLength(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(READ_TIMEOUT);
    });

    expect(screen.getByText("mark a")).toBeInTheDocument();

    // Следующее чтение начинается, не дожидаясь зависшего.
    act(() => {
      announceLocalCopiesChanged(USER_ID);
    });

    expect(readings).toHaveLength(3);

    // Зависшее отвечает пустым множеством, когда ответ уже никому не нужен.
    await resolveReading(1, new Set());
    await resolveReading(2, new Set(["a", "b"]));

    expect(screen.getByText("mark b")).toBeInTheDocument();
    expect(screen.getByText("mark a")).toBeInTheDocument();
    expectNeverDropped("a");
  });
});
