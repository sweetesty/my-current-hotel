import Link from "next/link";
import { ShieldCheck } from "lucide-react";

import { Logo } from "@/components/layout/logo";
import { SafeImage } from "@/components/ui/safe-image";
import { brand } from "@/lib/brand";
import { photoUrl } from "@/lib/data/photos";

/**
 * Split layout for every auth screen: form on the left, a single photograph and
 * one piece of reassurance on the right. The photo is decorative and carries
 * empty alt text.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  aside,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  aside?: { quote: string; attribution: string };
}) {
  const panel = aside ?? {
    quote:
      "Every host here completes identity verification, and every listing is checked by a person before it goes live.",
    attribution: `${brand.name} trust & safety`,
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      {/* ------------------------------------------------------------ form */}
      <div className="flex flex-col px-5 py-8 sm:px-10">
        <header className="mb-10">
          <Logo />
        </header>

        <main id="main" className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">
          <h1 className="text-h1">{title}</h1>
          {subtitle && <p className="mt-2 text-body text-fg-muted">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-body-sm text-fg-muted">{footer}</div>}
        </main>

        <footer className="mx-auto mt-10 w-full max-w-md">
          <p className="text-body-sm text-fg-subtle">
            By continuing you agree to our{" "}
            <Link href="/legal/terms" className="underline underline-offset-4 hover:text-fg">
              terms
            </Link>{" "}
            and{" "}
            <Link href="/legal/privacy" className="underline underline-offset-4 hover:text-fg">
              privacy policy
            </Link>
            .
          </p>
        </footer>
      </div>

      {/* ----------------------------------------------------------- aside */}
      <div className="relative hidden lg:block">
        <SafeImage
          src={photoUrl("1545324418-cc1a3fa10c00", 1600)}
          alt=""
          fill
          sizes="50vw"
          className="object-cover"
          wrapperClassName="absolute inset-0"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/20" aria-hidden />
        <figure className="absolute inset-x-0 bottom-0 p-10">
          <ShieldCheck className="mb-4 size-8 text-white/90" aria-hidden />
          <blockquote className="text-h2 font-normal leading-snug text-white">
            “{panel.quote}”
          </blockquote>
          <figcaption className="mt-3 text-body-sm text-white/70">{panel.attribution}</figcaption>
        </figure>
      </div>
    </div>
  );
}
