# Architecture & folder conventions

The structure below is adapted from the Binary Studio Academy reference project
[`BinaryStudioAcademy/bsa-winter-2022-2023-simpleland`](https://github.com/BinaryStudioAcademy/bsa-winter-2022-2023-simpleland)
(branch `development`). Follow it for all new code in Driftless.

Read this together with the root `CLAUDE.md`, which covers commands, tooling and
the current state of the repo.

## 1. The core idea: `packages` vs `libs`

Every package (`backend`, `frontend`, `shared`) has the same two top-level
folders under `src/`:

| Folder     | Holds                                                                  |
| ---------- | ---------------------------------------------------------------------- |
| `packages` | **Domain / business entities** — `users`, `projects`, `sites`, `auth`… |
| `libs`     | **Infrastructure and generic code** — everything not a business entity |

The same domain name appears in all three packages, and each side owns one layer
of it:

```
shared/src/packages/users/    → DTOs, api paths, validation schemas (the contract)
backend/src/packages/users/   → controller → service → repository → entity → model
frontend/src/packages/users/  → users-api.ts (typed HTTP client for that domain)
```

This is the property worth preserving: **to add a feature you open one folder
name in three places**, not fifteen scattered files.

### What goes in `libs`

```
libs/
  enums/        — app-wide as-const enums (ApiPath, AppEnvironment, …)
  types/        — app-wide types (ValueOf, ServerErrorResponse, …)
  interfaces/   — app-wide interfaces (IService, IRepository, IEntity)
  exceptions/   — error classes (ApplicationError, HttpError, ValidationError)
  helpers/      — pure functions, one folder per helper
  packages/     — infrastructure modules (see §3)
  plugins/      — backend-only: server middleware (authorization, file upload)
  components/   — frontend-only: shared UI components, one folder each
  hooks/        — frontend-only: shared React hooks, one folder each
```

`libs/packages/*` are **infrastructure** modules — `config`, `logger`, `http`,
`token`, `encrypt`, `database`, `storage`, `api`. They are _not_ business
entities; that is the only distinction from `src/packages/*`.

### Recursive `libs`

Any folder may have its own nested `libs/` holding what only that folder needs:

```
packages/users/
  libs/
    enums/               — enums used only by the users domain
    types/               — types used only by the users domain
    validation-schemas/  — schemas used only by the users domain
```

**Rule:** a thing lives in the nearest `libs/` that covers all its consumers.
Used by one domain → that domain's `libs/`. Used by two domains → the package's
top-level `libs/`. Used by frontend _and_ backend → `shared`.

## 2. Barrel files named after their folder

There is no `index.ts`. **Each folder exports through a file named after the
folder** (`users/users.ts`, `enums/enums.ts`, `types/types.ts`,
`controller/controller.ts`). The only `index.ts` is `shared/src/index.ts`, the
package's public entrypoint.

```
packages/users/
  users.ts                      ← barrel (the only file others import from)
  user.controller.ts
  user.service.ts
  user.repository.ts
  user.entity.ts
  libs/
    types/
      types.ts                  ← barrel
      user-sign-up-request-dto.type.ts
    enums/
      enums.ts                  ← barrel
      users-api-path.enum.ts
```

**Always import from the barrel, never from a sibling's internals:**

```ts
// Good
import { userService } from "~/packages/users/users";
import { type UserSignUpRequestDto } from "~/packages/users/users";

// Bad — reaches past the barrel
import { UserService } from "~/packages/users/user.service";
```

Inside a folder, importing its own files directly is fine (that is how the
barrel itself is built).

### Barrels are also composition roots

A barrel may instantiate the module's singleton and wire its dependencies. This
is where dependency injection happens — there is no DI container:

```ts
// libs/packages/config/config.ts
import { Config } from "./config.package";
import { logger } from "~/libs/packages/logger/logger";

const config = new Config(logger);

export { config };
export { type IConfig } from "./libs/interfaces/interfaces";
```

```ts
// packages/users/users.ts
const userRepository = new UserRepository(UserModel);
const userService = new UserService(userRepository, config, encrypt);
const userController = new UserController(logger, userService);

export { userController, userService };
export { type UserSignUpRequestDto } from "./libs/types/types";
```

Classes stay dependency-free and testable (everything arrives through the
constructor); the barrel is the only place that knows the concrete graph.

When a folder holds both a barrel and an implementation class, the
implementation goes in `<name>.package.ts` (`config.package.ts`,
`controller.package.ts`) and `<name>.ts` is the barrel.

## 3. File naming

All files and folders are **kebab-case**, with a suffix declaring the file's
role:

| Suffix                      | Contents                                      |
| --------------------------- | --------------------------------------------- |
| `*.type.ts`                 | one exported type                             |
| `*.enum.ts`                 | one `as const` object + its name              |
| `*.validation-schema.ts`    | one Zod schema                                |
| `*.interface.ts`            | one `I`-prefixed interface                    |
| `*.controller.ts`           | HTTP route definitions for a domain           |
| `*.service.ts`              | business logic                                |
| `*.repository.ts`           | data access                                   |
| `*.entity.ts`               | domain entity (private fields + `toObject()`) |
| `*.model.ts`                | ORM/table model                               |
| `*.package.ts`              | implementation class behind a barrel          |
| `*.slice.ts` / `actions.ts` | frontend store slice and its thunks           |

One concept per file. A file named `user-sign-up-request-dto.type.ts` exports
exactly `UserSignUpRequestDto`. Exception: types that refer to each other
recursively may share one file, named after the main type
(`document-block-node.type.ts` holds the block, list item, task item and
paragraph nodes of a document).

DTO naming follows a fixed grammar:
`<Entity><Action><Request|Response>Dto` — `UserSignUpRequestDto`,
`ProjectGetAllResponseDto`, `SectionUpdateParametersDto`.

## 4. Backend layering (adapted to Hono/Bun)

```
controller → service → repository → model
                ↓
             entity
```

- **Controller** — declares routes, validates input against the shared schema,
  calls the service, maps the result to an HTTP response. No business logic.
- **Service** — business logic. Knows nothing about HTTP.
- **Repository** — all database access. Returns **entities**, never raw rows.
- **Entity** — private fields, a private constructor, static `initialize()` /
  `initializeNew()` factories, and `toObject()` / `toNewObject()` serializers.
  This is what keeps DB shape from leaking into API responses.
- **Model** — the ORM table definition.

Generic contracts live in `libs/interfaces/`:

```ts
interface IService<T = unknown> {
  find(id: unknown): Promise<T>;
  findAll(): Promise<{ items: T[] }>;
  create(payload: unknown): Promise<T>;
  update(id: unknown, payload: unknown): Promise<T>;
  delete(): Promise<boolean>;
}
```

A domain that does not need every method implements
`Omit<IService, "delete">` rather than throwing.

**Driftless deviation:** the reference project builds routes with a Fastify
`Controller` base class. On Hono, keep the same split — a `*.controller.ts` that
owns the route table for its domain and is mounted by the server-application
module — but implement it with `app.route()` / `Hono` sub-apps instead of
inheriting from a base class.

## 5. Frontend layering (adapted to Next.js App Router)

The reference project is a Vite SPA with `src/pages/` + react-router + Redux
slices. Driftless is Next.js App Router, so:

| Reference project             | Driftless                                   |
| ----------------------------- | ------------------------------------------- |
| `src/pages/<page>/<page>.tsx` | `src/_pages/<page>/<page>.tsx`              |
| page-local `components/`      | `src/_pages/<page>/components/` (unchanged) |
| page-local `libs/`            | `src/_pages/<page>/libs/` (unchanged)       |
| react-router route table      | `src/app/<route>/page.tsx` (thin re-export) |
| `src/libs/components/`        | `src/libs/components/` (unchanged)          |
| `src/libs/hooks/`             | `src/libs/hooks/` (unchanged)               |
| `src/packages/<domain>/`      | `src/packages/<domain>/` (unchanged)        |
| `src/slices/`                 | only if a client store is introduced        |

### `_pages` holds the pages; `app` only routes to them

**No page UI is written inside `app/`.** A page is a normal component in
`src/_pages/<page>/<page>.tsx`, exported by name like any other component, with
its own `components/` and `libs/` beside it exactly as in the reference project.
The file under `app/` exists only to bind that component to a URL:

```tsx
// src/_pages/sites/sites.tsx
const Sites: React.FC = () => {
  return <PageLayout>…</PageLayout>;
};

export { Sites };
```

```tsx
// src/app/sites/page.tsx
import { type Metadata } from "next";

import { Sites } from "~/_pages/sites/sites";

const metadata: Metadata = { title: "Sites" };

export { metadata };
export default Sites;
```

Route files stay this thin — metadata, params plumbing, `generateStaticParams`,
and the default export. Everything else belongs in `_pages`.

Why: it keeps `app/` a readable map of the URL space, keeps page code under the
same folder/barrel rules as the rest of `src/` (App Router's own conventions —
mandatory `page.tsx`/`layout.tsx` names, default exports, `_`-prefixed private
folders — fight those rules), and makes a page movable between URLs by editing
one import.

The leading underscore mirrors the App Router's private-folder convention and
guarantees the folder is never mistaken for a route segment if it later ends up
under `app/`.

> **Current repo state:** the frontend's `app/` sits at the package root and
> `src/` does not exist yet, so the `~/*` alias resolves to nothing. When the
> first real page lands, move `app/` to `src/app/` and create `src/_pages/`,
> `src/libs/`, `src/packages/`. Next.js supports `src/app/` natively; this is a
> `git mv` plus nothing else.

Keep the domain API clients exactly as the reference has them: one
`<domain>-api.ts` class per domain extending a shared `HttpApi` base from
`libs/packages/api/`, instantiated in the domain barrel with `config`, `http`
and `storage` injected.

Shared UI components are one folder each, holding the component plus its styles,
re-exported from `libs/components/components.ts`. Props type is always named
`Properties` and components are typed `React.FC<Properties>`.

### Build the UI from shadcn/ui

**Use [shadcn/ui](https://ui.shadcn.com) components wherever one exists.** Do not
hand-roll a button, dialog, dropdown, select, form field, table, toast, tabs,
popover, sheet or command palette — add the shadcn primitive and build on it.
Writing a bespoke component is the exception, and it needs a reason: no shadcn
equivalent exists, or the behaviour genuinely differs from what the primitive
does.

shadcn is not a dependency — the CLI copies source into the repo, which we then
own. Rules for living with that:

```
src/libs/components/
  ui/                       ← shadcn-generated, vendored, left as the CLI writes it
    button.tsx
    dialog.tsx
    dropdown-menu.tsx
  page-layout/              ← our own components, folder-per-component as usual
    page-layout.tsx
  components.ts             ← the single barrel both kinds are re-exported from
```

- **Add components with the CLI** (`pnpm dlx shadcn@latest add button dialog`),
  never by copying snippets by hand — that keeps later `add`/diff runs working.
- **Keep `ui/` flat and unedited.** These files are vendored: they are exempt
  from the folder-per-component rule, from `Properties`/`React.FC` typing, and
  from the exports-at-end-of-file rule. Reformatting them by hand only creates
  conflicts on the next update.
- **Do not fork a primitive — wrap it.** Project-specific behaviour goes in our
  own component next door, which composes the `ui/` one. Restyling through the
  primitive's own variants (`cva`) is fine and preferred.
- **Everything is imported from `libs/components/components.ts`**, shadcn
  primitives included, so the rest of the app never reaches into `ui/` directly
  and swapping an implementation stays a one-line change in the barrel.
- **Theme through tokens, not per-component overrides.** shadcn's CSS variables
  live in `app/globals.css` alongside the existing `@theme inline` block; change
  the design there and every component follows.

As installed here (CLI `shadcn@4`, preset `radix-nova`, base color neutral):
`components.json` aliases are `components: ~/libs/components`,
`ui: ~/libs/components/ui`, `utils: ~/libs/helpers/helpers`. The CLI writes to
`src/components/ui` by default, so after `init` the folder was moved and the
aliases rewritten. Generated components import `cn` from the **`cn` npm
package**, not from a local helper; `libs/helpers/helpers.ts` re-exports it so
our own code keeps importing from the barrel. `--radius` in `globals.css` is set
to `0.5rem` to match the design's 8px corners.

### Server components are the default

Patterns below are taken from `resume-assistant`, a Next 16 + shadcn app already
running this `_pages` convention in production. Use it as the second reference
for anything App-Router-shaped.

A page in `_pages` is an **async server component**. It does its own data
loading, awaits `cookies()`/`params`, and renders. `"use client"` goes on the
leaves that genuinely need interactivity — a form, a dropdown, a component using
hooks — never on a page or a layout.

Shell first, data streamed in. Never make the whole page wait on a fetch: render
the static frame immediately and put each fetch behind its own `<Suspense>`:

```tsx
// _pages/profiles/profiles.tsx — server component, no fetching
const ProfilesPage: FC = async () => {
  return (
    <div>
      <h1>{t("profiles.title")}</h1>
      <Suspense fallback={<ProfilesListSkeleton />}>
        <ProfilesListLoader />
      </Suspense>
    </div>
  );
};
```

```tsx
// …/libs/components/profiles-list-loader/profiles-list-loader.tsx
const ProfilesListLoader: FC = async () => {
  const { ok, profiles } = await getProfilesWithGoals();

  if (!ok) {
    throw new Error("Failed to fetch profiles");
  }

  return profiles.map((profile) => <ProfileCard key={…} profile={profile} />);
};
```

So each data-backed region is a **triple**: `<x>-loader` (async, fetches),
`<x>-skeleton` (the fallback), and the presentational component they render.
An error thrown in a loader is caught by the nearest `error.tsx`.

Fetches shared by two Suspense boundaries go through React `cache()` so the
request is deduped to one round-trip. Note that React memoizes `GET` fetches per
request automatically but **not** `POST` — those need `cache()` explicitly.

Segment files earn their keep: `loading.tsx` and `error.tsx` per route group
(`error.tsx` must be `"use client"` and takes `{ error, reset }`).

### The frontend domain package on Next

On a Next frontend the domain package under `src/packages/<domain>/` replaces
the SPA's single `<domain>-api.ts` class with two clearly separated halves:

```
packages/profile/
  api/                        ← reads: async fns called from server components
    get-profiles-with-goals.ts
  libs/
    actions/                  ← writes: "use server" mutations
      profile-delete.action.ts
    hooks/                    ← client-side hooks wrapping those actions
    types/  validation-schemas/
  profile.ts                  ← barrel, as always
```

Reads run on the server, send the session through the session helper (see
"Route groups, layouts and auth" below), and never reach the browser. They get
their own barrel, `api/api.ts`, next to the domain barrel: client components
import the domain barrel for its server actions, and a read re-exported there
would pull `next/headers` into the client bundle and fail the build. Writes are server actions (`"use server"`, suffix `.action.ts`) that
mutate and then call `updateTag(...)` to revalidate the affected cache tags.
Client components call actions through `useMutation`, not `fetch`.

**Actions return errors, they do not throw them.** Wrap each action so a thrown
auth failure becomes a typed result the client can branch on:

```ts
const profileDeleteAction = withAuthAccessException(async (id: string) => { … });
// → ProfileDeleteResponseDto | ActionErrorResponseDto
```

with `ActionErrorResponseDto` as a discriminated `{ error: true; status; message }`
and an `isActionError` type predicate on the client side.

### Route groups, layouts and auth

Route groups `(name)` organise `app/` without touching the URL. The reference
splits the tree by **access level**, and the layout of each group enforces it:

```
app/[locale]/(main)/
  (auth)/layout.tsx           → signed-in users are redirected away
    sign-in/page.tsx
    sign-up/page.tsx
  (authenticated)/layout.tsx  → app chrome for signed-in users
    error.tsx  loading.tsx
    profiles/page.tsx
  (public)/…
```

The auth layout is an async server component — it reads cookies before anything
renders, so a signed-in user never sees the sign-in screen flash:

```tsx
const AuthLayout: FC<PropsWithChildren> = async ({ children }) => {
  const cookieStore = await cookies();

  if (cookieStore.get("access_token") && cookieStore.get("refresh_token")) {
    redirect(AppRoute.ROOT);
  }

  return (
    <>
      <PublicHeader />
      <div className="…">{children}</div>
      <Footer />
    </>
  );
};

export default AuthLayout;
```

The page under it stays trivial — the form is a client component in
`_pages/(auth)/libs/components/sign-in-form/`:

```tsx
import { SignInForm } from "~/_pages/(auth)/libs/components/components";

const SignInPage = () => <SignInForm />;

export default SignInPage;
```

Layout redirects are the second line of defence, not the first: the real gate is
middleware (`src/proxy.ts` in Next 16), which classifies the path as public or
protected and redirects before any render. Keep the URL list in one
`AppRoute` `as const` enum that both the middleware and the components use.

In Driftless that is `frontend/src/proxy.ts`: `AppRoute` and the access map
`APP_ROUTE_ACCESS` (`SIGNED_IN` / `SIGNED_OUT`) live together in
`libs/enums/app-route.enum.ts`, and `getAccessRedirect()` turns path + "has a
session cookie" into a redirect. The proxy only sees whether the cookie exists;
the protected page itself asks the backend (`GET /auth/me`) and handles a
rejected cookie. The `(auth)` layout does not read cookies — the example above
is the reference's, with its old cookie pair.

The session lives in **one httpOnly cookie, `session`**, never in
`localStorage` ([ADR-0005](../docs/adr/0005-postgres-drizzle-and-db-sessions.md)).
The reference's pair of `access_token` + `refresh_token` cookies with a
transparent refresh is **not** used: the backend keeps sessions in its
database, so a session is revoked with a `DELETE` and there is nothing to
refresh. The browser never talks to the backend, so the backend returns the
token in the sign-up/sign-in response body and the Next server action sets the
cookie: httpOnly, `Secure` everywhere but development, `SameSite=Lax`,
`path=/`, `expires` equal to the backend's `session.expiresAt`.

One module owns the cookie: `src/libs/packages/session/`. It is the only code
that reads, sets or deletes `session`, and the only code that puts the token
into a backend request (`Authorization: Bearer <token>`). Server actions,
pages and the proxy call it instead of touching `cookies()`:

- `startSession(session)` — sign-up/sign-in actions, after the backend answer
  passed the shared Zod schema;
- `requestApiWithSession(path, options)` — any request on behalf of the
  signed-in user. No cookie: redirect to sign-in. A 401 (session revoked on
  another device, or expired): redirect to `AppRoute.SESSION_EXPIRED`;
- `endSession()` — sign-out: `POST /auth/sign-out`, then the cookie is deleted
  whatever the backend answered;
- `closeRejectedSession()` — the GET route handler at
  `AppRoute.SESSION_EXPIRED`. A page cannot delete a cookie while it renders,
  and a plain redirect to sign-in would be bounced back to `/` by the proxy as
  long as the stale cookie is there. The handler deletes the cookie only after
  the backend confirms a 401, so a link to it from another site cannot sign a
  user out;
- `hasSessionCookie(request.cookies)` — the proxy's optimistic check.

The token never leaves the Next server: server actions map the backend's
answer to their own client DTO before returning it.

### Pitfalls seen in the reference — do not copy these

- **`[auth]` as a folder name.** A dynamic segment, not a route group, so
  `/anything/sign-in` renders the sign-in page alongside `/auth/sign-in` —
  duplicate URLs with no canonical. Use a literal `auth/` folder or a `(auth)`
  group.
- **Route groups that wrap nothing** (`(auth-sign)` with no layout of its own)
  add a level without adding meaning.
- **`"use client"` in roughly half the components.** The boundary belongs as far
  down the tree as it will go; a component that only renders props does not need
  it.
- **`components.json` aliases pointing at a folder that does not exist**
  (`"components": "~/libs/ui"`). Set ours to real paths so the CLI writes where
  we expect.

**Caveat:** the reference bans default exports. Next.js **requires** a default
export from `page.tsx`, `layout.tsx`, `error.tsx`, `route.ts` and friends — the
files under `app/` are the documented exception, and there the default export is
a re-export of a named component from `_pages` (`export default Sites;`), not a
place to declare one.

## 6. The `shared` contract package

`shared` holds everything both sides must agree on, and nothing else:

- DTO types for every request and response
- API path enums (`UsersApiPath`, `ProjectsApiPath`)
- validation schemas (used by the backend to validate, by the frontend to
  validate the same form before sending)
- shared enums, error classes and generic types (`ValueOf`, `HttpCode`)

Every domain re-exports through `packages/<domain>/<domain>.ts`, and
`shared/src/index.ts` re-exports every domain plus `libs`. Both sides then
import the _same_ symbols, so an API change breaks compilation on both sides at
once — which is the whole point.

**Driftless deviation:** the reference imports the built output
(`from "shared/build/index.js"`, a `.js` ESM specifier). Driftless resolves
`@shared/*` straight to source via tsconfig paths with
`moduleResolution: "bundler"`, so:

- import as `import { type UserSignUpRequestDto } from "@shared/index"`
- **no `.js` extension** on relative imports — the reference's `.js` suffixes are
  a NodeNext requirement that does not apply here
- validation schemas use **Zod**, not Joi

## 7. Code idioms carried over

These match the rules already in `eslint.config.js` and the global TypeScript
rules; the reference project enforces them too.

- **No `enum`.** An `as const` object plus `ValueOf<typeof X>` for the type.
- **No `export *`** and no default exports (except the Next.js files above).
- **Exports at the end of the file**, never inline on the declaration:

  ```ts
  type ValueOf<T> = T[keyof T];

  export { type ValueOf };
  ```

- **Inline type modifier:** `import { type Foo } from "…"`, not
  `import type { Foo } from "…"`.
- **Explicit member accessibility** on every class member (`public`, `private`).
- **Interfaces are `I`-prefixed**; type aliases are plain PascalCase.
- **Max 3 parameters** per function — beyond that, pass one options object
  (destructured in the signature, with a local `Constructor`/`Properties` type).
- Prefer `type` over `interface` for data shapes; `interface` is for contracts
  that classes implement.

## 8. Adding a new domain — checklist

Adding `posts`:

1. `shared/src/packages/posts/` — `libs/enums/posts-api-path.enum.ts`,
   `libs/types/*.type.ts` (DTOs), `libs/validation-schemas/*.validation-schema.ts`,
   each with its barrel, plus `posts.ts`.
2. Re-export the domain from `shared/src/index.ts`.
3. `backend/src/packages/posts/` — `post.model.ts`, `post.entity.ts`,
   `post.repository.ts`, `post.service.ts`, `post.controller.ts`, and `posts.ts`
   wiring them together; re-export the domain's types from
   `libs/types/types.ts` (which re-exports from `@shared/index`).
4. Mount the controller in the server-application module.
5. `frontend/src/packages/posts/` — `posts-api.ts` + `posts.ts` barrel.
6. Build the UI in `src/_pages/posts/`, importing only from
   `~/packages/posts/posts`, and bind it to a URL with a thin
   `src/app/posts/page.tsx`.
