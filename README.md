# Didrah (دیدراه)

Didrah is a strategic decision-support workspace. The current frontend MVP lets organizational decision-makers record and revisit Brand Strategy issues.

## Requirements

- Node.js 20.9 or newer
- npm

## Install and run

```sh
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>.

## Quality commands

Run these from `frontend/`:

```sh
npm run lint
npm run build
```

## Current limitations

Projects are saved only in this browser's localStorage. Brand Strategy is the implemented MVP path; the other four paths are marked Demo. No AI analysis, orchestration, monitoring, authentication, approvals, reporting, database, or API is implemented. See [docs/product.md](docs/product.md) and [docs/architecture.md](docs/architecture.md).
