# Code story — export-import 07: DOCX and zip import: unpack limits, paths, DOCX losses

Kind: pr · Epic: export-import · Ticket: 07 · PR: - · Language: en

## 1. What was wrong

The import dialog of ticket 06 took only `.md`, `.markdown`, `.html` and `.htm`. Word documents and archives of Markdown with their pictures could not be imported. This PR adds `.docx` (mammoth) and `.zip` (fflate) with the unpack limits and path rules of ADR-0025, decisions 14 and 15. Pictures reach the parser's byte list and stay "Image not imported" until ticket 08.

- Requirement: [Ticket 07, the point](../issues/07-docx-и-zip.md#суть)

## 2. The first pass unpacks nothing and judges the catalogue

Code: `frontend/src/_pages/documents/libs/import-document/libs/helpers/read-zip-catalogue.helper.ts:66-80` · key lines: 67, 68, 71, 78

```tsx
  try {
    unzipSync(bytes, {
      filter: ({ compression, name, originalSize, size }) => {
        entries.push({ compression, name, originalSize, size });

        return false;
      },
    });
  } catch {
    return { message: UNREADABLE_MESSAGE, status: "refused" };
  }

  if (entries.some(({ name }) => isUnsafePath(name))) {
    return { message: UNSAFE_PATH_MESSAGE, status: "refused" };
  }
```

- What it does: runs `unzipSync` with a `filter` that records each entry's name, sizes and method and always returns false, so nothing is unpacked, then refuses the whole archive if any path is unsafe (the later checks of the same function judge the method, the entry count, the declared sizes and the ratio).
- Why here: the ticket and ADR-0025, decision 15, prescribe `unzipSync` in two passes with a catalogue pass first; the streaming `Unzip` is ruled out by the ADR's spike (a 64 KiB chunk swelled to 67 MB, 5 000 entries overflowed the stack).
- Without it: a bomb would be unpacked before it is judged, and an unsafe path would reach the documents.
- Requirement: [Ticket 07, the point](../issues/07-docx-и-zip.md#суть)
- Risks and test gaps: the sizes are what the archive declares; fflate caps a liar's entry at its declared size, which the test only checks as 'cut or refused'. The first-pass checks run on the entries' names as the zip stores them, no Unicode normalisation.

## 3. The second pass unpacks only the chosen entries

Code: `frontend/src/_pages/documents/libs/import-document/libs/helpers/read-import-archive.helper.ts:117-121` · key lines: 118

```ts
  try {
    unpacked = unzipSync(bytes, { filter: ({ name }) => chosen.has(name) });
  } catch {
    return { message: UNREADABLE_MESSAGE, status: "refused" };
  }
```

- What it does: unpacks with `unzipSync` and a `filter` that names only the documents, pictures and files under `assets/` chosen from the catalogue, and treats any error as "This archive can't be read".
- Why here: the ticket names this second pass; per-kind size limits (5 MiB text, picture and file limits) are checked before it, from the declared sizes.
- Without it: every entry, including skipped ones, would be unpacked, or an unpacking error would escape as an exception in the dialog.
- Requirement: [Ticket 07, the point](../issues/07-docx-и-zip.md#суть)
- Risks and test gaps: encrypted entries are not detected up front: they surface as an unpacking error and refuse the whole archive; no test builds an encrypted zip.

## 4. The 100-document limit counts the run, not one archive

Code: `frontend/src/_pages/documents/libs/components/import-documents-dialog/import-documents-dialog.tsx:358-364` · key lines: 358

```tsx
    if (used + archive.documents.length > ImportLimit.DOCUMENTS_MAX) {
      return failure(
        used === 0
          ? `This archive holds ${String(archive.documents.length)} documents; up to ${String(ImportLimit.DOCUMENTS_MAX)} can be imported at a time`
          : `This archive holds ${String(archive.documents.length)} documents, and ${String(used)} others are already chosen; up to ${String(ImportLimit.DOCUMENTS_MAX)} can be imported at a time`,
      );
    }
```

- What it does: refuses an archive whose documents would take the run past `ImportLimit.DOCUMENTS_MAX`, counting the documents the chosen files before it already hold.
- Why here: the ticket says the limit covers the chosen files and the files of archives together, and that an archive that would pass it is refused whole; the second wording for an already partly filled run is not recorded in the ticket.
- Without it: a run of many archives could make hundreds of documents, or an archive could be cut in half silently.
- Requirement: [Ticket 07, the point](../issues/07-docx-и-zip.md#суть)
- Risks and test gaps: the count is per run, in the order of the files; a retry does not recount.

## 5. mammoth is loaded by import() and fed both buffer kinds

Code: `frontend/src/_pages/documents/libs/import-document/parse-docx-file.ts:75-92` · key lines: 76, 85

```ts
  try {
    const mammoth = await import("mammoth");
    const bounded = repackBounded(bytes);
    const arrayBuffer = bounded.buffer.slice(
      bounded.byteOffset,
      bounded.byteOffset + bounded.byteLength,
    ) as ArrayBuffer;

    // The browser build of mammoth reads `arrayBuffer`, its Node build only
    // `buffer` (tests): the second is added where Node's Buffer exists.
    ({ value: html } = await mammoth.convertToHtml(
      typeof Buffer === "undefined"
        ? { arrayBuffer }
        : { arrayBuffer, buffer: Buffer.from(bounded) },
    ));
  } catch {
    return refused(UNREADABLE_MESSAGE);
  }
```

- What it does: loads mammoth with a dynamic `import()`, converts the already bounded DOCX bytes (next section) to HTML (pictures as `data:` addresses) with `arrayBuffer` and, where Node's `Buffer` exists, `buffer` too, and turns any failure into a refusal.
- Why here: the ticket requires mammoth to load only through the dialog's `import()`; why mammoth's Node build ignores `arrayBuffer` is not recorded in the ticket (found while writing the test).
- Without it: mammoth's 379 572-byte chunk would join a page's first load, or the test would not read the DOCX.
- Requirement: [Ticket 07, the point](../issues/07-docx-и-zip.md#суть)
- Risks and test gaps: the browser path (`arrayBuffer` only) is exercised by the screenshot run, not by vitest, which runs mammoth's Node build.

## 6. Rework round 1: mammoth is handed only bytes bounded by the declared sizes

Code: `frontend/src/_pages/documents/libs/import-document/parse-docx-file.ts:22-33` · key lines: 23, 29

```ts
const repackBounded = (bytes: Uint8Array): Uint8Array => {
  const parts = unzipSync(bytes, { filter: ({ name }) => !name.endsWith("/") });

  return zipSync(
    Object.fromEntries(
      Object.entries(parts).map(([name, content]) => [
        name,
        [content, { level: 0 }],
      ]),
    ),
  );
};
```

- What it does: unpacks every part with fflate, whose output buffer is the size the catalogue declares (a liar's stream is cut at that size, not refused), and writes the parts back as a zip with no compression.
- Why here: the verifier measured a DOCX declaring 1 kB for `word/document.xml` whose stream inflated to 300 MiB: jszip, inside mammoth, inflates by the real stream and the process grew by 313 MB. After this step jszip inflates nothing, so the DOCX path is bounded like the zip path; a cut part is broken XML (the file is refused) or a cut picture.
- Without it: a 25 MiB DOCX at a 1000:1 ratio could aim at about 25 GB and freeze the tab.
- Requirement: [Ticket 07, the point](../issues/07-docx-и-zip.md#суть)
- Risks and test gaps: the unpacked parts and the stored copy are in memory together (at most the catalogue's 250 MiB twice); `import-docx.test.ts` holds that mammoth gets only stored parts and the lying part at its declared size, and turns red without the repack.

## 7. What was deliberately not changed

- Nothing is uploaded: every picture stays "Image not imported: <name>" in the document and the summary (ticket 08).
- `parseImportFile` and the DOM pass of ticket 05 are untouched; a DOCX goes through them as the HTML mammoth makes.

## 8. How it was checked

- `pnpm lint && pnpm typecheck && pnpm test`: exit 0 (3071 frontend and shared tests, 920 backend tests).
- `pnpm --filter @driftless/frontend build`: exit 0; the mammoth chunk (379 572 bytes) is in no page's first load (`.next/diagnostics/route-bundle-stats.json`).
- Browser run on a dev server: a .docx, a .zip and an unsafe .zip through the dialog, screenshot `07-screenshots/import-docx-zip.png`.

## Check yourself

1. Why is a zip's catalogue read with a filter that returns false instead of a streaming reader that stops at a limit?
   - Answer: the ADR's spike showed the streaming reader cannot stop exactly (one 64 KiB chunk swelled to 67 MB) and overflows the stack on 5 000 entries, while the catalogue pass costs no unpacking.
   - Lines: `frontend/src/_pages/documents/libs/import-document/libs/helpers/read-zip-catalogue.helper.ts:67-71`

2. What stops a liar's zip that declares 100 bytes and holds 100 MiB?
   - Answer: the second pass unpacks each chosen entry only up to its declared size, and the limits are judged on the declared sizes in the catalogue, so the lie truncates its own entry.
   - Lines: `frontend/src/_pages/documents/libs/import-document/libs/helpers/read-import-archive.helper.ts:118`

3. What stops a DOCX whose `word/document.xml` declares 1 kB and inflates to hundreds of MiB, given that mammoth's jszip inflates by the real stream?
   - Answer: mammoth never sees the original: every part is unpacked by fflate into a buffer of its declared size (the lie is cut) and written back stored, so jszip inflates nothing; the cut XML then fails to parse and the file is refused.
   - Lines: `frontend/src/_pages/documents/libs/import-document/parse-docx-file.ts:23-29`

## 9. What review found and what remains

> VERIFIED; debt: repackBounded holds the unpacked parts plus a stored copy, about 2x the declared size at the 250 MiB cap (parse-docx-file.ts:22-33)
> Noted: a throw inside repackBounded is caught by the surrounding try (parse-docx-file.ts:75-91) and refuses the file — no separate handling needed.
> Review depth: low — default: the profile has no review.depth.wave
> Review tokens: 163447
>
> Could not verify: the browser build of mammoth (arrayBuffer) on the repacked bytes; tests run the Node build.

Code: `frontend/src/_pages/documents/libs/import-document/parse-docx-file.ts:22-33` · key lines: 23

```ts
const repackBounded = (bytes: Uint8Array): Uint8Array => {
  const parts = unzipSync(bytes, { filter: ({ name }) => !name.endsWith("/") });

  return zipSync(
    Object.fromEntries(
      Object.entries(parts).map(([name, content]) => [
        name,
        [content, { level: 0 }],
      ]),
    ),
  );
};
```
