import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { ContentPage, Section } from "@/components/layout/content-page";
import { LEGAL_BY_SLUG, LEGAL_DOCS } from "@/lib/content/legal";

type Props = { params: Promise<{ slug: string }> };

/** Prerendered: policy text changes rarely and must load fast from a footer link. */
export function generateStaticParams() {
  return LEGAL_DOCS.map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const doc = LEGAL_BY_SLUG[slug];
  if (!doc) return { title: "Not found" };
  return { title: doc.title, description: doc.intro };
}

export default async function LegalPage({ params }: Props) {
  const { slug } = await params;
  const doc = LEGAL_BY_SLUG[slug];
  if (!doc) notFound();

  return (
    <ContentPage
      title={doc.title}
      updated={doc.updated}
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

      <Section id="other-policies" title="Other policies">
        <ul>
          {LEGAL_DOCS.filter((d) => d.slug !== doc.slug).map((d) => (
            <li key={d.slug}>
              <Link href={`/legal/${d.slug}`}>{d.title}</Link>
            </li>
          ))}
          <li>
            <Link href="/help/contact">Contact us</Link>
          </li>
        </ul>
      </Section>
    </ContentPage>
  );
}
