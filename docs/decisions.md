# Decisions

- Use Next.js App Router with TypeScript, Tailwind CSS, and ESLint for the frontend foundation.
- Keep dependencies limited to the framework, React, styling pipeline, TypeScript, and lint tooling; avoid UI, state-management, icon, and chart libraries.
- Implement a typed `Project` model and default each new project to the Brand Strategy path. Derive titles deterministically from the first words of the issue description.
- Use `crypto.randomUUID()` when available, with a browser-safe fallback for older environments.
- Store projects under the versioned `didrah.projects.v1` localStorage key behind a small repository abstraction. This is temporary MVP persistence; a later API can replace it.
- Keep project creation client-side and handle empty input, invalid IDs, malformed stored data, and browser storage failures without claiming analysis has run.
