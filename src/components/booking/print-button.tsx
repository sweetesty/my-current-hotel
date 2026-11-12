"use client";

import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * Print, or save as PDF.
 *
 * The receipt page carried a line of text telling people to "print or save as
 * PDF with your browser's print command" and gave them no button to do it
 * with, while the trip page beside it offered "Download receipt" — which only
 * navigated here and downloaded nothing.
 *
 * `window.print()` rather than generating a PDF server-side. Every browser's
 * print dialogue already offers Save as PDF, it uses the `print:` styles this
 * page is written against, and it keeps the receipt a document the guest can
 * read rather than a file they have to open. A real PDF pipeline would be a
 * dependency, a font-embedding problem and a second layout to maintain, for
 * an outcome the browser already produces.
 *
 * A client component purely because the page is a Server Component and this
 * needs one event handler.
 */
export function PrintButton({ label = "Print or save as PDF" }: { label?: string }) {
  return (
    <Button
      variant="secondary"
      size="sm"
      leadingIcon={<Printer aria-hidden />}
      onClick={() => window.print()}
    >
      {label}
    </Button>
  );
}
