import { Home } from "lucide-react";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { EmptyState } from "@/components/ui/feedback";

export default function ListingNotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-2xl px-4 py-20 sm:px-6">
        <EmptyState
          icon={Home}
          title="This listing isn't available"
          description="It may have been removed by the host, paused while it's updated, or the link may be wrong. Our search will find you something comparable."
          primaryAction={{ label: "Search stays", href: "/search" }}
          secondaryAction={{ label: "Back to home", href: "/" }}
        />
      </main>
      <SiteFooter />
    </>
  );
}
