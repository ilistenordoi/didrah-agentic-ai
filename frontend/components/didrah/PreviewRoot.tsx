"use client";

import { useParams } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { DidrahProvider, useDidrahContext } from "./data/context";
import { sampleAdapter, samplePreview } from "./data/sample-adapter";
import { DidrahShell } from "./Shell";
import { useTheme, type Theme } from "@/lib/didrah/theme";
import type { Run } from "@/lib/didrah/types";

/** DESIGN PREVIEW ONLY: /didrah-preview/… over labelled sample data, gated by NEXT_PUBLIC_DIDRAH_PREVIEW=1. */
export function PreviewRoot({ children }: { children: ReactNode }) {
  const params = useParams<{ qid?: string }>();
  const qid = params.qid && params.qid !== "new" ? decodeURIComponent(params.qid) : null;
  return (
    <DidrahProvider adapter={sampleAdapter} projectId="sample" base="/didrah-preview" questionId={qid}>
      <DidrahShell banner={<PreviewBar />}>{children}</DidrahShell>
    </DidrahProvider>
  );
}

/** Preview-only controls, in English, outside the product UI. Not part of the design. */
function PreviewBar() {
  const { reload, state, go } = useDidrahContext();
  const [theme, setTheme] = useTheme();
  useEffect(() => samplePreview.subscribe(reload), [reload]);
  return (
    <div dir="ltr" className="no-print border-b border-[#2a2f45] bg-[#0b0d16] text-[13px] text-[#c9cde0]">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-1.5 lg:px-6">
        <b className="text-white">Didrah design preview</b>
        <span className="text-[#9aa0b8]">Fictional sample data · not connected to the API</span>
        <label className="ms-auto flex items-center gap-2">
          Run state
          <select value={state.runState ?? ""} onChange={(e) => samplePreview.setRunState(e.target.value as Run["state"])} className="rounded border border-white/20 bg-[#151a2c] px-1.5 py-1 text-white">
            <option value="complete_limited">Complete, limited</option>
            <option value="running">Running</option>
            <option value="partial">Partial</option>
            <option value="blocked">Blocked</option>
            <option value="failed">Failed</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          Theme
          <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)} className="rounded border border-white/20 bg-[#151a2c] px-1.5 py-1 text-white">
            <option value="light">Light · Paper and ink</option>
            <option value="dark">Dark · Charcoal</option>
          </select>
        </label>
        <a href="/didrah-preview/states" className="rounded px-2 py-1 hover:bg-white/10">States</a>
        <button type="button" onClick={() => { samplePreview.reset(); go("desk"); }} className="rounded px-2 py-1 hover:bg-white/10">Reset</button>
      </div>
    </div>
  );
}
