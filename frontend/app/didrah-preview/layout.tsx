import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { PreviewRoot } from "@/components/didrah/PreviewRoot";

export const metadata = { robots: { index: false, follow: false } };

/** Design preview over labelled sample data. Off unless NEXT_PUBLIC_DIDRAH_PREVIEW=1 (keep it off in production). */
export default function DidrahPreviewLayout({ children }: { children: ReactNode }) {
  if (process.env.NEXT_PUBLIC_DIDRAH_PREVIEW !== "1") notFound();
  return (
    <Suspense>
      <PreviewRoot>{children}</PreviewRoot>
    </Suspense>
  );
}
