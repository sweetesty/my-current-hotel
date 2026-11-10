"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, Grid3x3, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SafeImage } from "@/components/ui/safe-image";
import type { Photo } from "@/lib/data/types";
import { cn } from "@/lib/utils";

/**
 * Listing gallery.
 *
 * One slideshow at every breakpoint, not a mosaic on desktop and a carousel on
 * mobile. The mosaic showed five photos at postage-stamp size and cropped all
 * of them square — a bedroom and a courtyard both become an ambiguous rectangle
 * — so it answered "how many photos are there" rather than "what does this
 * place look like", which is the only question the gallery exists to answer.
 *
 * Tapping or clicking the image opens the full picture, uncropped.
 */
export function Gallery({ photos, title }: { photos: Photo[]; title: string }) {
  const [open, setOpen] = React.useState(false);
  const [index, setIndex] = React.useState(0);
  const [current, setCurrent] = React.useState(0);
  const trackRef = React.useRef<HTMLDivElement>(null);

  /**
   * Autoplay is PAUSED, not stopped, by interaction — it resumes when the
   * pointer leaves. Stopping permanently on the first hover means a reader who
   * brushes the gallery on the way to the booking card never sees it advance
   * again, which is indistinguishable from it being broken.
   */
  const [paused, setPaused] = React.useState(false);

  const openAt = (i: number) => {
    setIndex(i);
    setOpen(true);
  };

  const step = React.useCallback(
    (delta: number) => setIndex((i) => (i + delta + photos.length) % photos.length),
    [photos.length],
  );

  /**
   * Scroll the track rather than translating it. Native scroll-snap gives
   * momentum, rubber-banding and trackpad swipe for free, and it keeps the
   * photos reachable by keyboard and screen reader in document order — all of
   * which a transform-based carousel has to reimplement badly.
   */
  const goTo = React.useCallback(
    (i: number) => {
      const track = trackRef.current;
      if (!track) return;
      // Wraps, so the arrows behave the same way autoplay does.
      const wrapped = (i + photos.length) % photos.length;
      track.scrollTo({ left: wrapped * track.clientWidth, behavior: "smooth" });
    },
    [photos.length],
  );

  /**
   * Auto-advance every 4 seconds.
   *
   * Held off whenever advancing would fight the reader or waste work:
   *   - a single photo has nowhere to go
   *   - the lightbox is open, where they are reading one image deliberately
   *   - the pointer is over the gallery, or focus is inside it
   *   - the tab is hidden, which would otherwise queue up scrolls that all
   *     land at once on return
   *   - prefers-reduced-motion is set; a carousel that moves on its own is
   *     exactly what that setting is asking us not to do
   */
  React.useEffect(() => {
    if (photos.length < 2 || open || paused) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;

    let timer: ReturnType<typeof setInterval>;

    const start = () => {
      timer = setInterval(() => {
        const track = trackRef.current;
        if (!track) return;
        const at = Math.round(track.scrollLeft / track.clientWidth);
        const next = at >= photos.length - 1 ? 0 : at + 1;
        track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
      }, 4000);
    };

    const onVisibility = () => {
      clearInterval(timer);
      if (!document.hidden) start();
    };

    start();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [photos.length, open, paused]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step]);

  if (!photos.length) return null;

  return (
    <>
      <div
        className="relative -mx-4 sm:mx-0"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
        // Touch drag counts as interaction; without this the timer fights the
        // reader's own swipe mid-gesture.
        onTouchStart={() => setPaused(true)}
      >
        {/* ----------------------------------------------------- the track */}
        <div
          ref={trackRef}
          className="scrollbar-none flex snap-x snap-mandatory overflow-x-auto sm:overflow-hidden sm:rounded-xl"
          onScroll={(e) => {
            const el = e.currentTarget;
            setCurrent(Math.round(el.scrollLeft / el.clientWidth));
          }}
        >
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => openAt(i)}
              /**
               * Fixed heights per breakpoint, not an aspect ratio and not
               * clamp().
               *
               * An aspect ratio on a wide desktop produces an image taller
               * than the viewport — the title scrolls off and the thumbnails
               * land below the fold.
               *
               * An arbitrary clamp() height was the first attempt and it
               * silently failed: the class appeared in the markup but Tailwind
               * never emitted a rule for it, so height resolved to 0.
               *
               * (Written without the literal class here on purpose — Tailwind
               * scans comments too, and quoting it would emit a dead rule.)
               * The image uses `fill` and is therefore absolutely positioned,
               * so a zero-height parent means NO IMAGE AT ALL — the gallery
               * rendered as a bare thumbnail strip.
               *
               * Plain step classes always compile, and stepping at four
               * breakpoints is no worse than a formula here.
               */
              className="group relative h-64 w-full shrink-0 snap-center bg-bg-muted sm:h-80 md:h-96 lg:h-[28rem]"
              aria-label={`Photo ${i + 1} of ${photos.length}: ${p.alt}. Opens full screen.`}
            >
              <SafeImage
                src={p.url}
                alt={p.alt}
                fill
                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 90vw, 1100px"
                priority={i === 0}
                className="hover-zoom object-cover"
                wrapperClassName="absolute inset-0"
              />
            </button>
          ))}
        </div>

        {/* --------------------------------------------------------- arrows */}
        {photos.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => goTo(current - 1)}
              aria-label="Previous photo"
              className="absolute left-3 top-1/2 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-fg shadow-e2 backdrop-blur transition hover:bg-surface sm:flex"
            >
              <ChevronLeft className="size-5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => goTo(current + 1)}
              aria-label="Next photo"
              className="absolute right-3 top-1/2 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-fg shadow-e2 backdrop-blur transition hover:bg-surface sm:flex"
            >
              <ChevronRight className="size-5" aria-hidden />
            </button>
          </>
        )}

        <p className="absolute bottom-3 right-4 rounded-full bg-black/60 px-2.5 py-1 text-caption text-white tnum">
          {current + 1} / {photos.length}
        </p>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => openAt(current)}
          className="absolute bottom-3 left-4 shadow-e2"
          leadingIcon={<Grid3x3 aria-hidden />}
        >
          Show all {photos.length}
        </Button>
      </div>

      {/* ------------------------------------------------------ thumbnails */}
      {photos.length > 1 && (
        <div className="scrollbar-none mt-2 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Choose a photo">
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={i === current}
              onClick={() => goTo(i)}
              aria-label={`Show photo ${i + 1}`}
              className={cn(
                "relative aspect-[4/3] h-16 shrink-0 overflow-hidden rounded-lg transition",
                i === current
                  ? "opacity-100 ring-2 ring-brand ring-offset-2 ring-offset-bg"
                  : "opacity-60 hover:opacity-100",
              )}
            >
              <SafeImage
                src={p.url}
                alt=""
                fill
                sizes="120px"
                className="object-cover"
                wrapperClassName="absolute inset-0"
              />
            </button>
          ))}
        </div>
      )}

      {/* ------------------------------------------------------- lightbox */}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/92 animate-fade-in" />
          <Dialog.Content
            className="fixed inset-0 z-50 flex flex-col animate-fade-in"
            aria-describedby={undefined}
          >
            <Dialog.Title className="sr-only">{title} — photo gallery</Dialog.Title>

            <div className="flex items-center justify-between px-4 py-3 text-white">
              <Dialog.Close asChild>
                <button
                  className="flex items-center gap-2 rounded-md px-3 py-2 text-body-sm transition-colors hover:bg-white/10"
                  aria-label="Close gallery"
                >
                  <X className="size-4" aria-hidden />
                  Close
                </button>
              </Dialog.Close>
              <p className="text-body-sm tnum" aria-live="polite">
                {index + 1} / {photos.length}
              </p>
            </div>

            <div className="relative flex-1">
              <SafeImage
                src={photos[index]!.url}
                alt={photos[index]!.alt}
                fill
                sizes="100vw"
                className="object-contain"
                wrapperClassName="absolute inset-0"
              />

              {photos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => step(-1)}
                    aria-label="Previous photo"
                    className="absolute left-3 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition-colors hover:bg-white/25"
                  >
                    <ChevronLeft className="size-5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => step(1)}
                    aria-label="Next photo"
                    className="absolute right-3 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition-colors hover:bg-white/25"
                  >
                    <ChevronRight className="size-5" aria-hidden />
                  </button>
                </>
              )}
            </div>

            <p className="px-6 py-3 text-center text-body-sm text-white/80">{photos[index]!.alt}</p>

            <div className="scrollbar-none flex gap-2 overflow-x-auto px-4 pb-5">
              {photos.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Go to photo ${i + 1}`}
                  aria-current={i === index}
                  className={cn(
                    "relative aspect-[4/3] h-16 shrink-0 overflow-hidden rounded-md transition-opacity",
                    i === index ? "opacity-100 ring-2 ring-white" : "opacity-50 hover:opacity-80",
                  )}
                >
                  <SafeImage
                    src={p.url}
                    alt=""
                    fill
                    sizes="100px"
                    className="object-cover"
                    wrapperClassName="absolute inset-0"
                  />
                </button>
              ))}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
