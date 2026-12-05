import { Suspense, type ReactNode } from "react";
import { DidrahRoot } from "@/components/didrah/Root";

/** Didrah workspace for a real project. Data comes only from apiAdapter; failures are shown, never replaced. */
export default function DidrahWorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense>
      <DidrahRoot>{children}</DidrahRoot>
    </Suspense>
  );
}
