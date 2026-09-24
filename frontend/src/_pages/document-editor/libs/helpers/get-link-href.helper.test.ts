import { describe, expect, it } from "vitest";
import { getLinkHref } from "./get-link-href.helper";

describe("getLinkHref", () => {
  it.each([
    ["https://example.com", "https://example.com/"],
    ["  http://example.com/path?q=1  ", "http://example.com/path?q=1"],
    ["mailto:maria@example.com", "mailto:maria@example.com"],
    ["HTTPS://Example.com/Docs", "https://example.com/Docs"],
    // Без схемы — https: так адрес набирают чаще всего.
    ["example.com/pricing", "https://example.com/pricing"],
  ])("принимает %j как %j", (input, href) => {
    expect(getLinkHref(input)).toBe(href);
  });

  it.each([
    "",
    "   ",
    "javascript:alert(1)",
    " JavaScript:alert(document.cookie)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.com",
    "https://",
  ])("отклоняет %j", (input) => {
    expect(getLinkHref(input)).toBeNull();
  });
});
