# Code story — debt-cleanup 08: Видимое название продукта: Larption вместо «Syncpad» и «Driftless»

Kind: pr · Epic: debt-cleanup · Ticket: 08 · PR: - · Language: en

## 1. What was wrong

The product showed two names: "Syncpad" in the interface and "Driftless" in mails, the default sender and export archive names. The owner chose one name, Larption.

- Requirement: [Суть](../issues/08-видимое-название-larption.md#суть)

## 2. One constant holds the name

Code: `shared/src/libs/constants/product-name.constant.ts:4-6` · key lines: 5

```ts
const PRODUCT_NAME = "Larption";

export { PRODUCT_NAME };
```

- What it does: Exports the visible product name; pages, the manifest, the sidebar and mail helpers read it through `@shared/index`.
- Why here: The ticket asks for a constant in `shared`; the next rename is then one edit.
- Without it: The name stays scattered over about twenty files.
- Requirement: [Срез работ, item 1](../issues/08-видимое-название-larption.md#срез-работ)
- Risks and test gaps: `.env.example` holds the literal name, because an environment file cannot import a constant; `DEFAULT_MAIL_FROM` and the schema's error message build the name from `PRODUCT_NAME`. A visible "Driftless" coming back is not caught by the scan test, which looks only for "Syncpad".

## 3. A scan keeps the old name out

Code: `shared/src/libs/constants/product-name.test.ts:23-32` · key lines: 28

```ts
describe("product name", () => {
  it("never writes the old name in the source", () => {
    const offenders = SCANNED.flatMap((directory) =>
      walk(path.join(ROOT, directory)),
    )
      .filter((file) => /\.(?:tsx?|mjs|json|css)$/.test(file))
      .filter((file) => readFileSync(file, "utf8").includes(OLD_NAME))
      .map((file) => path.relative(ROOT, file));

    expect(offenders).toEqual([]);
```

- What it does: Fails when any source file under the four scanned folders contains the old name.
- Why here: The ticket asks for a test on the pattern of `color-literals.test.ts`.
- Without it: A new page title could bring the old name back unnoticed.
- Requirement: [Тесты](../issues/08-видимое-название-larption.md#тесты)
- Risks and test gaps: It checks only the old name, not that every visible string uses the constant.

## 4. What was deliberately not changed

Package names, databases, browser storage keys, `X-Driftless-*` headers, lock names and the repository title in `CLAUDE.md` stay.

## 5. How it was checked

`gate fast` exit 0; `pnpm lint`, `pnpm typecheck`, `pnpm test` exit 0. No browser run.

## Check yourself

1. Why do storage keys such as `driftless-offline` keep their name?
   - Answer: Renaming them would orphan data already stored in users' browsers.
   - Lines: `shared/src/libs/constants/product-name.constant.ts:1-3`
2. Why does the test build the old name with `join`?
   - Answer: Otherwise the test file itself would contain the name and fail its own scan.
   - Lines: `shared/src/libs/constants/product-name.test.ts:8-9`
