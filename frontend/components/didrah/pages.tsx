"use client";

/** Route bodies. Each page.tsx renders one of these inside <DidrahRoot>. */
import { useSearchParams } from "next/navigation";
import { useDidrahContext } from "./data/context";
import { DidrahGate } from "./Shell";
import { DeskScreen } from "./screens/Desk";
import { NewQuestionScreen } from "./screens/NewQuestion";
import { QuestionScreen } from "./screens/Question";
import { LedgerScreen, LibraryScreen, MapScreen } from "./screens/Project";
import { MeetingScreen, PdfScreen, PhoneScreen, ReportScreen } from "./screens/Brief";
import type { SpineSection } from "@/lib/didrah/types";

const sections: SpineSection[] = ["overview", "context", "evidence", "findings", "options", "decision", "outputs"];

export function DeskPage() {
  const { go } = useDidrahContext();
  return <DidrahGate><DeskScreen go={go} /></DidrahGate>;
}

export function NewQuestionPage() {
  const { go } = useDidrahContext();
  return <DidrahGate needsQuestion={false}><NewQuestionScreen go={go} /></DidrahGate>;
}

export function QuestionPage() {
  const { go } = useDidrahContext();
  const raw = useSearchParams().get("section");
  const section = sections.includes(raw as SpineSection) ? (raw as SpineSection) : "overview";
  return <DidrahGate><QuestionScreen route={`q-${section}`} go={go} /></DidrahGate>;
}

export function BriefPage() {
  const { go } = useDidrahContext();
  const view = useSearchParams().get("view");
  return (
    <DidrahGate>
      {view === "report" ? <ReportScreen go={go} /> : view === "phone" ? <PhoneScreen go={go} /> : view === "print" ? <PdfScreen go={go} /> : <MeetingScreen go={go} />}
    </DidrahGate>
  );
}

export function LedgerPage() {
  return <DidrahGate needsQuestion={false}><LedgerScreen /></DidrahGate>;
}

export function MapPage() {
  const { go } = useDidrahContext();
  return <DidrahGate><MapScreen go={go} /></DidrahGate>;
}

export function SourcesPage() {
  const { go } = useDidrahContext();
  return <DidrahGate needsQuestion={false}><LibraryScreen go={go} /></DidrahGate>;
}
