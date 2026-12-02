"use client";
import { type FC, useEffect, useRef, useState } from "react";
import { cn } from "~/libs/helpers/helpers";

type Entry = { id: string; label: string };

type Properties = {
  // The cards on the page, in page order.
  entries: readonly Entry[];
};

// The band of the viewport a card must cross to count as the one in view:
// from the top down to 35% of the height.
const BAND_MARGIN = "0px 0px -65% 0px";

// How close to the end of its scroll a container counts as scrolled to the
// bottom, where the last card is current even though it never reaches the
// band.
const BOTTOM_SLACK = 4;

const isReducedMotion = (): boolean => {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
};

const isScrolledToBottom = (element: Element): boolean => {
  return (
    element.scrollHeight > element.clientHeight &&
    element.scrollTop + element.clientHeight >=
      element.scrollHeight - BOTTOM_SLACK
  );
};

// The table of contents beside the cards of /settings (wide screens only).
// A click scrolls to the card (no animation when the user asks for reduced
// motion), moves focus to it and puts its anchor in the address. The entry of
// the card in view is current (`aria-current="location"`): an
// IntersectionObserver watches which cards cross the top band of the
// viewport, the first of them wins; scrolled to the very bottom, the last
// card wins.
const SettingsToc: FC<Properties> = ({ entries }) => {
  const [activeId, setActiveId] = useState(entries[0]?.id ?? "");
  const visibleRef = useRef(new Set<string>());
  const isAtBottomRef = useRef(false);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      return;
    }

    const ids = entries.map((entry) => entry.id);
    const visible = visibleRef.current;
    const update = (): void => {
      const lastId = ids.at(-1);

      if (isAtBottomRef.current && lastId !== undefined) {
        setActiveId(lastId);

        return;
      }

      const first = ids.find((id) => visible.has(id));

      if (first !== undefined) {
        setActiveId(first);
      }
    };
    const observer = new IntersectionObserver(
      (records) => {
        for (const record of records) {
          if (record.isIntersecting) {
            visible.add(record.target.id);
          } else {
            visible.delete(record.target.id);
          }
        }

        update();
      },
      { rootMargin: BAND_MARGIN },
    );
    // The cards' own scroll container: the page's <main>, or the document
    // when the cards are not in one.
    const container =
      document.getElementById(ids[0] ?? "")?.closest("main") ??
      document.scrollingElement;
    const onScroll = (event: Event): void => {
      const target =
        event.target instanceof Document
          ? event.target.scrollingElement
          : event.target;

      // Another container (the notifications panel, a dialog) scrolling to
      // its end says nothing about the cards.
      if (container === null || target !== container) {
        return;
      }

      const isAtBottom = isScrolledToBottom(container);

      if (isAtBottom !== isAtBottomRef.current) {
        isAtBottomRef.current = isAtBottom;
        update();
      }
    };

    for (const id of ids) {
      const card = document.getElementById(id);

      if (card !== null) {
        observer.observe(card);
      }
    }

    // The cards scroll inside the page's <main>, not the window: a capturing
    // listener on the document hears it (and the scroll of any other
    // container, which `onScroll` ignores).
    document.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });

    return () => {
      observer.disconnect();
      document.removeEventListener("scroll", onScroll, { capture: true });
      visible.clear();
    };
  }, [entries]);

  return (
    <nav aria-label="On this page" className="flex flex-col gap-2">
      <p className="px-3.5 text-xs font-medium text-foreground-600">
        On this page
      </p>
      <ul className="flex flex-col gap-px">
        {entries.map((entry) => {
          const isActive = entry.id === activeId;

          return (
            <li key={entry.id}>
              <a
                href={`#${entry.id}`}
                aria-current={isActive ? "location" : undefined}
                onClick={(event) => {
                  const card = document.getElementById(entry.id);

                  if (card === null) {
                    return;
                  }

                  event.preventDefault();
                  card.scrollIntoView({
                    behavior: isReducedMotion() ? "auto" : "smooth",
                    block: "start",
                  });
                  card.focus({ preventScroll: true });
                  window.history.replaceState(null, "", `#${entry.id}`);
                  setActiveId(entry.id);
                }}
                className={cn(
                  "block rounded-r-md border-l-2 px-3 py-1 text-[13px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  isActive
                    ? "border-foreground font-medium text-foreground"
                    : "border-transparent text-foreground-600 hover:text-foreground",
                )}
              >
                {entry.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};

export { SettingsToc };
