import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { ContentPage, Section } from "@/components/layout/content-page";
import { HELP_ARTICLES, HELP_BY_SLUG } from "@/lib/content/help";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return HELP_ARTICLES.map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const article = HELP_BY_SLUG[slug];
  if (!article) return { title: "Not found" };
  return { title: article.title, description: article.summary };
}

export default async function HelpArticlePage({ params }: Props) {
  const { slug } = await params;
  const article = HELP_BY_SLUG[slug];
  // "contact" has its own route with a form, so it is deliberately not in the
  // article map and falls through to its own page.
  if (!article) notFound();

  return (
    <ContentPage
      title={article.title}
      intro={article.summary}
      toc={article.sections.map((s) => ({ id: s.id, label: s.title }))}
    >
      {article.sections.map((section) => (
        <Section key={section.id} id={section.id} title={section.title}>
          {section.body.map((paragraph, i) => (
            <p key={i}>{paragraph}</p>
          ))}
        </Section>
      ))}

      <Section id="still-stuck" title="Still stuck?">
        <p>
          <Link href="/help/contact">Message support</Link> — include the booking reference if there
          is one. Or browse the <Link href="/help">rest of the help centre</Link>.
        </p>
      </Section>
    </ContentPage>
  );
}
