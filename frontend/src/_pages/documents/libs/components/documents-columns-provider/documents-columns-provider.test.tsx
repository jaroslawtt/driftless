import { act, cleanup, render, screen } from "@testing-library/react";
import { type FC } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type DocumentsColumn } from "../../types/types";
import {
  DocumentsColumnsProvider,
  useDocumentsColumns,
} from "./documents-columns-provider";

const COOKIE_NAME = "documents-hidden-columns";

// Показывает, какие колонки провайдер считает скрытыми, и скрывает Versions.
const Probe: FC = () => {
  const { hiddenColumns, setColumnHidden } = useDocumentsColumns();

  return (
    <button
      type="button"
      onClick={() => {
        setColumnHidden("versions", true);
      }}
    >
      {`hidden: ${hiddenColumns.join(",")}`}
    </button>
  );
};

const renderProvider = (
  hiddenColumns: readonly DocumentsColumn[],
): ReturnType<typeof render> => {
  return render(
    <DocumentsColumnsProvider hiddenColumns={hiddenColumns}>
      <Probe />
    </DocumentsColumnsProvider>,
  );
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.cookie = `${COOKIE_NAME}=; Path=/; Max-Age=0`;
});

describe("DocumentsColumnsProvider (document-filters/05)", () => {
  it("в браузере выбор — из document.cookie, не из устаревшего prop сервера (страница из кэша back/forward)", () => {
    document.cookie = `${COOKIE_NAME}=versions; Path=/`;

    // Next восстановил RSC payload страницы, прочитанный до смены выбора.
    renderProvider(["created"]);

    expect(screen.getByRole("button")).toHaveTextContent("hidden: versions");
  });

  it("следующий флажок начинается с выбора из cookie, а не из prop", () => {
    document.cookie = `${COOKIE_NAME}=created; Path=/`;
    renderProvider([]);

    act(() => {
      screen.getByRole("button").click();
    });

    expect(screen.getByRole("button")).toHaveTextContent(
      "hidden: versions,created",
    );
    expect(document.cookie).toContain(`${COOKIE_NAME}=versions%2Ccreated`);
  });

  it("смена выбора доходит до всех провайдеров страницы", () => {
    document.cookie = `${COOKIE_NAME}=; Path=/`;
    render(
      <>
        <DocumentsColumnsProvider hiddenColumns={[]}>
          <Probe />
        </DocumentsColumnsProvider>
        <DocumentsColumnsProvider hiddenColumns={[]}>
          <Probe />
        </DocumentsColumnsProvider>
      </>,
    );

    const [first, second] = screen.getAllByRole("button");

    act(() => {
      first?.click();
    });

    expect(second).toHaveTextContent("hidden: versions");
  });

  it("setHiddenColumns заменяет весь выбор, пишет его в порядке таблицы и будит всех", () => {
    document.cookie = `${COOKIE_NAME}=versions; Path=/`;

    const ReplaceProbe: FC = () => {
      const { hiddenColumns, setHiddenColumns } = useDocumentsColumns();

      return (
        <button
          type="button"
          onClick={() => {
            setHiddenColumns(["edited", "owner"]);
          }}
        >
          {`hidden: ${hiddenColumns.join(",")}`}
        </button>
      );
    };

    render(
      <DocumentsColumnsProvider hiddenColumns={[]}>
        <ReplaceProbe />
        <Probe />
      </DocumentsColumnsProvider>,
    );

    const [replace, other] = screen.getAllByRole("button");

    act(() => {
      replace?.click();
    });

    expect(document.cookie).toContain(`${COOKIE_NAME}=owner%2Cedited`);
    expect(other).toHaveTextContent("hidden: owner,edited");
  });

  it("нет cookie в браузере — по умолчанию скрыта Created", () => {
    renderProvider([]);

    expect(screen.getByRole("button")).toHaveTextContent("hidden: created");
  });

  it("гидратация: сервер рисует по prop, браузер с той же cookie — без расхождения", async () => {
    document.cookie = `${COOKIE_NAME}=versions%2Cedited; Path=/`;
    const element = (
      <DocumentsColumnsProvider hiddenColumns={["versions", "edited"]}>
        <Probe />
      </DocumentsColumnsProvider>
    );
    const container = document.createElement("div");
    const onRecoverableError = vi.fn();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    container.innerHTML = renderToString(element);
    document.body.append(container);
    expect(container).toHaveTextContent("hidden: versions,edited");

    const root = await act(() =>
      hydrateRoot(container, element, { onRecoverableError }),
    );

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(container).toHaveTextContent("hidden: versions,edited");

    act(() => {
      root.unmount();
    });
    container.remove();
  });
});
