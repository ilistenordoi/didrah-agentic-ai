# Product

Didrah (دیدراه) is a strategic decision-support workspace for organizational decision-makers, not a chatbot. The long-term product includes an orchestrator, interactive strategy agent, proactive monitoring, evidence-based analysis, human approval, reports, and versioning.

## Current MVP

The Persian RTL dashboard focuses on Brand Strategy. Users can record a strategic issue, create a project, and revisit its details. The project flow uses FastAPI/PostgreSQL when `NEXT_PUBLIC_DIDRAH_API_URL` is configured; without it, the original browser-local mode remains available. Legacy localStorage records are not automatically changed or imported.

Projects can have XLSX, CSV, PDF, TXT, or MD files uploaded to the project File Library. File metadata is persisted in PostgreSQL and bytes are stored on configured local disk. New files are marked `uploaded`; spreadsheet preview, PDF extraction, and content analysis are not implemented. Business Strategy, Integrated Communications, Product Development, and Visual Identity Strategy remain Demo paths.

No AI analysis, monitoring, approval workflow, reports, or authentication is implemented.
