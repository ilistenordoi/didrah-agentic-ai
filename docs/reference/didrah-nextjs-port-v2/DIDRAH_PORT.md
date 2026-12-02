# Didrah frontend: Next.js port

The v0.5 design (Dossier + Guided, E1 logo, Paper and ink / Charcoal themes) written for the repo's stack:
Next.js App Router, React 19, TypeScript strict, Tailwind 4. It typechecks, lints and builds (`next build`) with no warnings on Next.js 16.4.6.

## What is real and what is not

- **Production routes** (`/projects/[id]/…`) read data only through `apiAdapter`. Every adapter method currently rejects with
  "not connected yet", and the screens show that as an error. There is no sample-data fallback anywhere.
- **Design preview** (`/didrah-preview/…`) runs on labelled sample data (project «نیلا», badge «داده نمونه»). It is off unless
  `NEXT_PUBLIC_DIDRAH_PREVIEW=1` at build time. Sample data lives in a separate root (`PreviewRoot.tsx`) and was checked to
  stay out of the production route bundles.
- Model output is rendered as text only. No `dangerouslySetInnerHTML` except the fixed theme script in `app/layout.tsx`.
- No backend credentials in the browser: the adapter is meant to wrap the repo's existing typed API client.

## Map

```
app/layout.tsx                          lang="fa" dir="rtl", Vazirmatn (OFL), no-flash theme script, favicon
app/globals.css                         imports styles/didrah/didrah.css (tailwind + tokens + @theme)
app/projects/[id]/(didrah)/             desk, questions/new, questions/[qid]?section=, questions/[qid]/brief?view=, ledger, map, sources
app/didrah-preview/                     same routes over sample data + states gallery (gated)
components/didrah/Root.tsx              production root: apiAdapter → DidrahProvider → DidrahShell
components/didrah/PreviewRoot.tsx       preview root + English preview bar (run state, theme, reset)
components/didrah/Shell.tsx             top bar (no side menu), theme toggle, toast, DidrahGate (loading / error / empty)
components/didrah/pages.tsx             route bodies
components/didrah/screens/*             Desk, NewQuestion, Question, Project (ledger, map, sources), Brief, States
components/didrah/data/adapter.ts       DidrahAdapter: the only seam to the backend
components/didrah/data/api-adapter.ts   TODO: implement over the existing API client (mapping notes inside)
components/didrah/data/context.tsx      provider: loads through the adapter, URL state (?section ?view ?focus ?number)
lib/didrah/workspace.ts                 ProjectData / QuestionWorkspace types + pure derivations (next step, stages, eligibility)
lib/didrah/{types,format,theme}.ts
styles/didrah/{tokens,didrah}.css       3-tier tokens, both themes
public/didrah-favicon.svg
```

## Integrating into didrah-agentic-ai (branch off feat/product-design)

1. Copy `components/didrah`, `lib/didrah`, `styles/didrah`, `public/didrah-favicon.svg` and the `app/` routes.
2. Merge `app/layout.tsx` into the existing one: keep its auth and providers; add `lang`, `dir`, `suppressHydrationWarning`,
   the font links and the theme script. Merge `globals.css` so there is one `@import "tailwindcss"`.
3. Implement `api-adapter.ts` over the existing typed client. Keep auth, persistent run state, clarification, decision gating
   and approval on the server; the adapter only calls them.
4. Decide what `app/projects/[id]/page.tsx` becomes (redirect to `./desk` is the simplest). The existing
   management-dashboard, contextual-assistant and strategy-consultation components are not removed by this port.
5. Reuse `lib/strategic-domains.ts` for `suggestDomain` instead of `data/suggest-domain.ts`.

## Versions

Built and checked against **next 16.4.6 / react 19.3.1** (the versions in your app), with the Next 16 flat ESLint config
(`eslint .`, including the React Compiler rules). `npm audit --omit=dev` reports 0 vulnerabilities. When integrating,
keep the app's own dependency versions; this package.json is only for building the port on its own.

Verify the archive: `MANIFEST.sha256` lists every file (run `sha256sum -c MANIFEST.sha256` inside the folder).

## Commands

```
npm install
npm run typecheck && npm run lint
NEXT_PUBLIC_DIDRAH_PREVIEW=1 npm run build && npm start   # then open /didrah-preview
```
