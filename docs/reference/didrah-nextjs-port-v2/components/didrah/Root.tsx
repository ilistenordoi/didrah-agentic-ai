"use client";

import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { apiAdapter } from "./data/api-adapter";
import { DidrahProvider } from "./data/context";
import { DidrahShell } from "./Shell";

/**
 * Client root for the Didrah workspace at /projects/[id]/…: real backend through apiAdapter, no sample fallback, ever.
 * The adapter is chosen here because adapters hold functions and cannot cross the server/client boundary.
 * The design preview has its own root (PreviewRoot.tsx), so sample data never ships in these routes' bundles.
 */
export function DidrahRoot({ children }: { children: ReactNode }) {
  const params = useParams<{ id?: string; qid?: string }>();
  const qid = params.qid && params.qid !== "new" ? decodeURIComponent(params.qid) : null;

  const id = decodeURIComponent(params.id ?? "");
  return (
    <DidrahProvider adapter={apiAdapter} projectId={id} base={`/projects/${encodeURIComponent(id)}`} questionId={qid}>
      <DidrahShell>{children}</DidrahShell>
    </DidrahProvider>
  );
}

