import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsToc } from "./settings-toc";

const ENTRIES = [
  { id: "toc-profile", label: "Profile" },
  { id: "toc-sessions", label: "Sessions" },
  { id: "toc-danger", label: "Danger zone" },
] as const;

type ObserverCallback = (entries: Partial<IntersectionObserverEntry>[]) => void;

let observers: { callback: ObserverCallback; targets: Element[] }[] = [];

class IntersectionObserverStub {
  private readonly record: { callback: ObserverCallback; targets: Element[] };

  public constructor(callback: ObserverCallback) {
    this.record = { callback, targets: [] };
    observers.push(this.record);
  }

  public observe(target: Element): void {
    this.record.targets.push(target);
  }

  public unobserve(): void {}

  public disconnect(): void {
    this.record.targets = [];
  }
}

const scrollIntoView = vi.fn();

const stubReducedMotion = (isReduced: boolean): void => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: isReduced && query === "(prefers-reduced-motion: reduce)",
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
};

const renderPage = () => {
  return render(
    <>
      <main>
        {ENTRIES.map((entry) => (
          <section
            key={entry.id}
            id={entry.id}
            tabIndex={-1}
            aria-label={entry.label}
          >
            {entry.label}
          </section>
        ))}
      </main>
      <SettingsToc entries={ENTRIES} />
    </>,
  );
};

const link = (name: string): HTMLElement => {
  return screen.getByRole("link", { name });
};

const card = (id: string): HTMLElement => {
  const element = document.getElementById(id);

  if (element === null) {
    throw new Error(`No card ${id}`);
  }

  return element;
};

beforeEach(() => {
  observers = [];
  vi.stubGlobal("IntersectionObserver", IntersectionObserverStub);
  stubReducedMotion(false);
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  vi.unstubAllGlobals();
  scrollIntoView.mockReset();
});

describe("SettingsToc", () => {
  it("lists every card as a link to its anchor, the first one current", () => {
    renderPage();

    const navigation = screen.getByRole("navigation", { name: "On this page" });

    expect(navigation).toBeInTheDocument();
    expect(
      screen.getAllByRole("link").map((element) => element.textContent),
    ).toEqual(["Profile", "Sessions", "Danger zone"]);
    expect(link("Sessions")).toHaveAttribute("href", "#toc-sessions");
    expect(link("Profile")).toHaveAttribute("aria-current", "location");
    expect(link("Sessions")).not.toHaveAttribute("aria-current");
  });

  it("a click scrolls the card into view smoothly, focuses it and makes it current", () => {
    renderPage();

    fireEvent.click(link("Sessions"));

    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "start",
    });
    expect(scrollIntoView.mock.contexts[0]).toBe(card("toc-sessions"));
    expect(card("toc-sessions")).toHaveFocus();
    expect(link("Sessions")).toHaveAttribute("aria-current", "location");
    expect(link("Profile")).not.toHaveAttribute("aria-current");
  });

  it("jumps with no animation when the user asks for reduced motion", () => {
    stubReducedMotion(true);
    renderPage();

    fireEvent.click(link("Danger zone"));

    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: "auto",
      block: "start",
    });
    expect(card("toc-danger")).toHaveFocus();
  });

  it("follows the card in view: aria-current moves with the observer", () => {
    renderPage();

    const observer = observers.at(-1);

    expect(observer?.targets.map((target) => target.id)).toEqual([
      "toc-profile",
      "toc-sessions",
      "toc-danger",
    ]);

    act(() => {
      observer?.callback([
        { target: card("toc-profile"), isIntersecting: false },
        { target: card("toc-sessions"), isIntersecting: true },
      ]);
    });

    expect(link("Sessions")).toHaveAttribute("aria-current", "location");
    expect(link("Profile")).not.toHaveAttribute("aria-current");

    act(() => {
      observer?.callback([
        { target: card("toc-sessions"), isIntersecting: false },
        { target: card("toc-danger"), isIntersecting: true },
      ]);
    });

    expect(link("Danger zone")).toHaveAttribute("aria-current", "location");
    expect(link("Sessions")).not.toHaveAttribute("aria-current");
  });

  it("marks the last card when the cards' container reaches its bottom, not when another container does", () => {
    renderPage();

    const scrolledToBottom = (element: HTMLElement): void => {
      Object.defineProperty(element, "scrollHeight", { value: 2000 });
      Object.defineProperty(element, "clientHeight", { value: 800 });
      element.scrollTop = 1200;
    };
    const panel = document.createElement("div");

    document.body.append(panel);
    scrolledToBottom(panel);
    fireEvent.scroll(panel);

    expect(link("Profile")).toHaveAttribute("aria-current", "location");
    expect(link("Danger zone")).not.toHaveAttribute("aria-current");

    const main = document.querySelector("main") as HTMLElement;

    scrolledToBottom(main);
    fireEvent.scroll(main);

    expect(link("Danger zone")).toHaveAttribute("aria-current", "location");
    panel.remove();
  });
});
