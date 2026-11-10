import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { ContentPage, Section } from "@/components/layout/content-page";
import { COMPANY_BY_SLUG, COMPANY_PAGES } from "@/lib/content/company";

type Props = { params: Promise<{ slug: string }> };

/**
 * about / trust / careers / press / partners.
 *
 * A route GROUP, so these sit at /about rather than /company/about — the
 * footer links to the short form and those are the URLs people expect.
 *
 * generateStaticParams keeps the set closed: any other slug 404s rather than
 * rendering an empty shell, which matters because this route is at the root
 * and would otherwise swallow every unmatched single-segment path.
 */
export function generateStaticParams() {
  return COMPANY_PAGES.map((p) => ({ slug: p.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = COMPANY_BY_SLUG[slug];
  if (!page) return { title: "Not found" };
  return { title: page.title, description: page.intro };
}

export default async function CompanyPage({ params }: Props) {
  const { slug } = await params;
  const page = COMPANY_BY_SLUG[slug];
  if (!page) notFound();

  return (
    <ContentPage
      title={page.title}
      intro={page.intro}
      toc={page.sections.map((s) => ({ id: s.id, label: s.title }))}
    >
      {page.sections.map((section) => (
        <Section key={section.id} id={section.id} title={section.title}>
          {section.body.map((paragraph, i) => (
            <p key={i}>{paragraph}</p>
          ))}
        </Section>
      ))}
    </ContentPage>
  );
}
