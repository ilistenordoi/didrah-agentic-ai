# Didrah UI Design System

The current dashboard uses a calm blue palette and shared CSS custom properties in `frontend/app/globals.css`:

- `--brand-navy` and `--brand-deep` for navigation and dark surfaces
- `--brand-blue`, `--brand-tech`, and `--brand-light` for actions and interactive states
- `--brand-ice` and `--brand-bg` for highlighted surfaces and the page background
- `--success`, `--warning`, `--danger`, and `--info` for states that carry those meanings

Dashboard cards, summary metrics, workflow rows, empty states, and navigation share these tokens. Operational metrics come from project and saved-decision APIs. The current backend does not provide organization-wide business KPI or chart feeds, so Real Mode explains that limitation instead of inventing values.

## Dashboard data modes

The dashboard defaults to Real Mode. Its project and decision sections continue using the existing APIs/local repository. Business KPI, chart, and insight fixtures live separately in `frontend/lib/dashboard-demo-data.ts`; they are fictional design-preview content and are never sent to APIs or written to project storage. In development, users can switch modes. Production builds hide the switch unless `NEXT_PUBLIC_DIDRAH_DASHBOARD_DEMO_ENABLED=true` is explicitly set at build time. Demo content is marked «داده‌های نمایشی» and is not presented as actual analysis.

The dashboard currently has no backend integration for aggregated organizational KPIs, trends, or cross-project insights. Real Mode therefore shows a concise empty state and points users to project-scoped calculations and evidence.

## Navigation behavior

The desktop sidebar can collapse to an icon rail; the preference uses the namespaced browser key `didrah.ui.sidebar-collapsed.v1`. On mobile, navigation opens in a right-side drawer with Escape, backdrop, focus, and scroll handling. Brand Strategy remains available; future modules are grouped separately and remain non-clickable demo items.

The collapsed rail keeps the brand mark and its toggle in a dedicated top stack, then centers navigation icons in consistent rows. Main workspace, active Brand Strategy, future modules, and help/settings are visually separated. Future modules share one layered icon in the rail; activating it opens a small named, non-navigable popover. Help and settings use separate icons and stay near the bottom.

## Dashboard metrics and charts

Operational project/decision counts are labeled separately from business KPIs. Demo KPIs retain the fixture values and use neutral comparison chips: increases/decreases do not imply favorable/unfavorable business meaning. The awareness trend uses an explicitly labeled zero-to-100 percent axis; its x-axis is intentionally chronological from left to right, with the period stated in each label. Trend points expose exact values and periods on hover and keyboard focus. The association bars share one RTL, zero-based origin and a common 0–100% scale.

Demo insights are presented as an illustrative main finding and a data limitation, with source notes visually secondary. Their cards do not use a success color to imply that an increase is necessarily good. Real Mode remains an honest empty state for organization-wide business charts and KPIs because those APIs are not available.

## Typography

IRANSans weights 300, 400, 500, 700 and 900 are optional runtime fonts. Put locally licensed WOFF2 files in `frontend/app/fonts/` using the existing `IRANSansWeb` filenames. Development serves these files when present. For a licensed local production preview, start Next.js with `DIDRAH_LOCAL_FONTS=true`. These files stay outside Git and are excluded from deployment tracing. Missing or disabled fonts fall back to Tahoma, Segoe UI, Arial and system UI. Neither the build nor the clean checkout needs the vendor package.

## Navigation scope

Projects, project-scoped files, and saved manager decisions have working routes or dashboard anchors. Settings, help, and non-Brand-Strategy modules remain visibly marked as coming soon or demo-only; the dashboard does not present those destinations as working features.

## Strategic workspace

Dashboard entry preserves the question while the manager selects a module. The domain registry supplies availability in API mode. A conservative Persian/English keyword match may suggest one module; ambiguous questions remain unclassified. Selecting a contract-only module cannot start work. The original question travels through the existing tab-scoped handoff.

The project route uses six URL-backed stages. Tab changes remain in the browser's history and keep panel forms mounted. The assistant uses the current project and run, offers existing analysis and clarification actions, and shows recorded statuses without simulated progress. On wide screens it sits on the left; narrower layouts use an expandable overlay. Adaptive investigation defaults to off.

History reads recent analysis runs, manager decisions and versioned artifact metadata. The evidence stage offers an explicit, project-scoped readiness inspection for CSV/XLSX. Detailed artifact approval, richer readiness resolution, report generation and general-purpose conversation remain outside this UI increment.

## Dossier handoff

The live frontend now uses the handoff’s Paper and Ink and Charcoal role palettes, a top navigation bar and a project-local dossier index. On narrow screens the index becomes a scrollable tab row. The assistant retains its existing real analysis and clarification controls. Its position changes from an adjoining panel to a compact overlay as available width decreases.

Vazirmatn 33.003 is self-hosted with its SIL Open Font License. The active design requests Vazirmatn and system fallbacks. Existing local fonts remain separate. The theme follows the operating system until the user picks a theme in the header.

Prototype fixtures, store and hash router are outside the live app. Existing fixture-backed dashboard charts remain isolated behind their preview control and carry the «داده نمونه» label. The dossier uses existing project routes and API contracts. Cross-project activity, a strategy map, meeting and phone briefs, PDF export and relationships between findings and options are outside this increment.
