import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { ContentPage, Section } from "@/components/layout/content-page";
import { COMPANY_BY_SLUG } from "@/lib/content/company";

/**
 * Linked from the site footer on every page, and did not exist — so the
 * footer carried five dead links sitewide. Content lives in
 * @/lib/content/company so five pages that differ only in prose do not become
 * five copies of the same layout.
 */
const doc = COMPANY_BY_SLUG["partners"];

export const metadata: Metadata = {
  title: doc?.title ?? "Not found",
  description: doc?.intro,
};

export default function Page() {
  if (!doc) notFound();

  return (
    <ContentPage
      title={doc.title}
      intro={doc.intro}
      toc={doc.sections.map((s) => ({ id: s.id, label: s.title }))}
    >
      {doc.sections.map((section) => (
        <Section key={section.id} id={section.id} title={section.title}>
          {section.body.map((paragraph, i) => (
            <p key={i}>{paragraph}</p>
          ))}
        </Section>
      ))}
    </ContentPage>
  );
}
