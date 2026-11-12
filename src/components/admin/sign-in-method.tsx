import { KeyRound, Mail } from "lucide-react";

/**
 * How this account signs in, said with an icon rather than implied by one.
 *
 * The user list drew a plain envelope beside every address. Next to an email
 * that reads as "signs in with a password", and for a Google account it is
 * simply wrong — those have no password, so offering a reset to one of them
 * sends somebody round a loop that cannot end.
 *
 * Google's mark is inlined as SVG rather than pulled from a CDN: the brand
 * colours are the recognisable part, and lucide has no Google glyph.
 */
export function SignInMethod({ providers }: { providers: string[] }) {
  const hasGoogle = providers.includes("google");
  const hasPassword = providers.includes("email");

  // Unknown rather than assumed. The lookup is admin-only and can fail.
  if (providers.length === 0) {
    return <KeyRound className="size-3 shrink-0 text-fg-subtle" aria-label="Sign-in method unknown" />;
  }

  return (
    <span className="flex shrink-0 items-center gap-1">
      {hasGoogle && (
        <svg
          viewBox="0 0 24 24"
          className="size-3.5 shrink-0"
          role="img"
          aria-label="Signs in with Google"
        >
          <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.9Z" />
          <path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24Z" />
          <path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.6V6.7H1.4a12 12 0 0 0 0 10.8l4-3.1Z" />
          <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.7l4 3.1C6.3 7 8.9 4.8 12 4.8Z" />
        </svg>
      )}
      {hasPassword && (
        <Mail
          className="size-3 shrink-0"
          aria-label={hasGoogle ? "Also signs in with a password" : "Signs in with email and password"}
        />
      )}
    </span>
  );
}
