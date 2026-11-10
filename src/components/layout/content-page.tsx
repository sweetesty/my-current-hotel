import Link from "next/link";

import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

/**
 * Shell for long-form content: policies, legal text, help articles.
 *
 * Measure is capped around 70 characters because these pages are read, not
 * scanned — full-width body copy at desktop widths is where people give up and
 * contact support instead.
 */
export function ContentPage({
  title,
  updated,
  intro,
  toc,
  children,
}: {
  title: string;
  /** ISO date. Rendered as the "last updated" line a policy legally needs. */
  updated?: string;
  intro?: React.ReactNode;
  toc?: { id: string; label: string }[];
  children: React.ReactNode;
}) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-[1100px] px-4 py-10 sm:px-6 sm:py-14">
        <header className="mb-8 max-w-[70ch]">
          <h1 className="text-h1 text-fg">{title}</h1>
          {updated && (
            <p className="mt-2 text-body-sm text-fg-subtle">
              Last updated{" "}
              <time dateTime={updated}>
                {new Date(updated).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </time>
            </p>
          )}
          {intro && <div className="mt-4 text-body text-fg-muted">{intro}</div>}
        </header>

        <div className="gap-12 lg:flex">
          {toc && toc.length > 0 && (
            <nav aria-label="On this page" className="mb-8 shrink-0 lg:sticky lg:top-24 lg:mb-0 lg:h-fit lg:w-56">
              <p className="mb-2 text-caption uppercase tracking-wide text-fg-subtle">On this page</p>
              <ul className="space-y-1.5">
                {toc.map((t) => (
                  <li key={t.id}>
                    <Link
                      href={`#${t.id}`}
                      className="text-body-sm text-fg-muted underline-offset-4 transition-colors hover:text-brand hover:underline"
                    >
                      {t.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          <div className="min-w-0 max-w-[70ch] flex-1 space-y-8">{children}</div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

/** One titled section, linkable from the table of contents. */
export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-h4 text-fg">{title}</h2>
      <div className="mt-3 space-y-3 text-body text-fg-muted [&_a]:text-brand [&_a]:underline [&_a]:underline-offset-4 [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">
        {children}
      </div>
    </section>
  );
}
