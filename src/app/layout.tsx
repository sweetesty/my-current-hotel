import type { Metadata, Viewport } from "next";
import { Inter, Inter_Tight } from "next/font/google";
import { Toaster } from "sonner";

import { cookies } from "next/headers";

import { ThemeProvider } from "@/components/theme-provider";
import { brand } from "@/lib/brand";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const interTight = Inter_Tight({
  subsets: ["latin"],
  variable: "--font-inter-tight",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(brand.url),
  title: {
    default: `${brand.name} — ${brand.tagline}`,
    template: `%s · ${brand.name}`,
  },
  description: brand.description,
  applicationName: brand.name,
  openGraph: {
    type: "website",
    siteName: brand.name,
    title: `${brand.name} — ${brand.tagline}`,
    description: brand.description,
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0c100e" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  /**
   * Resolve the theme on the SERVER so the class is in the HTML we send, and
   * the page never paints the wrong colours.
   *
   * Only an explicit choice can be known here — "system" depends on the
   * device, which the server cannot see. For that case we emit no class and
   * let the prefers-color-scheme media query in globals.css decide, which is
   * also flash-free because it is pure CSS.
   */
  const stored = (await cookies()).get("mch-theme")?.value;
  const themeClass = stored === "dark" ? "dark" : stored === "light" ? "light" : undefined;

  return (
    <html lang="en" className={themeClass} suppressHydrationWarning data-scroll-behavior="smooth">
      {/*
        suppressHydrationWarning on <body> as well as <html>.

        Browser extensions routinely stamp attributes onto <body> before React
        hydrates — password managers, accessibility tools and dev tooling all
        do it. The server HTML here is exactly
        `<body class="...">`, so any extra attribute in the client tree came
        from outside the app and there is nothing to fix in the code.

        This suppresses attribute mismatches on this element ONLY, one level
        deep. It does not hide genuine mismatches in any child, so a real
        hydration bug inside the tree still reports normally.
      */}
      <body suppressHydrationWarning className={`${inter.variable} ${interTight.variable} antialiased`}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-brand focus:px-4 focus:py-2 focus:text-brand-fg"
        >
          Skip to main content
        </a>
        <ThemeProvider>
          {children}
          <Toaster
            position="bottom-right"
            // Lifted on small screens so toasts clear the mobile tab bar.
            offset={{ bottom: "calc(5rem + env(safe-area-inset-bottom))", right: "1rem" }}
            mobileOffset={{ bottom: "calc(5rem + env(safe-area-inset-bottom))", left: "1rem", right: "1rem" }}
            toastOptions={{
              classNames: {
                toast:
                  "!bg-surface-overlay !border-border !text-fg !shadow-e3 !rounded-xl !font-sans",
                description: "!text-fg-muted",
                actionButton: "!bg-brand !text-brand-fg",
                cancelButton: "!bg-bg-muted !text-fg-muted",
              },
            }}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}
