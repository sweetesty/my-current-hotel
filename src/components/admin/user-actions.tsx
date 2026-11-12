"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Ban, BadgeCheck, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form";
import { setAccountStatusAction, setIdentityStatusAction } from "@/server/actions/admin-users";
import { deleteUserAccountAction } from "@/server/actions/admin-delete-account";

/**
 * Suspend, reinstate, verify, reject.
 *
 * Shared by the user list, the user detail page and the verification queue,
 * which between them had six decorative buttons. One component so a decision
 * means the same thing wherever it is taken.
 *
 * Suspending and rejecting ask for a reason first. Both are told to the
 * person they happen to, and "your account has been suspended" with no
 * explanation is how somebody legitimate concludes the site is broken rather
 * than that they should get in touch.
 */

export function AccountStatusButton({
  userId,
  status,
  size = "sm",
}: {
  userId: string;
  status: string;
  size?: "sm" | "md";
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [asking, setAsking] = React.useState(false);
  const [reason, setReason] = React.useState("");

  const suspended = status === "suspended";

  function apply(next: "active" | "suspended") {
    startTransition(async () => {
      const result = await setAccountStatusAction({ userId, status: next, reason });

      if (!result.ok) {
        toast.error(result.error, { duration: 7000 });
        return;
      }

      setAsking(false);
      setReason("");
      toast.success(next === "suspended" ? "Account suspended." : "Account reinstated.");
      router.refresh();
    });
  }

  if (asking) {
    return (
      <div className="w-full space-y-2">
        <Textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="Why is this account being suspended? The person is told."
          aria-label="Reason for suspension"
        />
        <div className="flex gap-2">
          <Button
            size="sm"
            className="text-danger-fg"
            variant="secondary"
            disabled={pending || !reason.trim()}
            onClick={() => apply("suspended")}
          >
            {pending ? "Suspending…" : "Confirm suspension"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return suspended ? (
    <Button
      size={size}
      variant="secondary"
      disabled={pending}
      onClick={() => apply("active")}
      leadingIcon={<RotateCcw aria-hidden />}
    >
      {pending ? "Reinstating…" : "Reinstate"}
    </Button>
  ) : (
    <Button
      size={size}
      variant="secondary"
      className="text-danger-fg"
      disabled={pending}
      onClick={() => setAsking(true)}
      leadingIcon={<Ban aria-hidden />}
    >
      Suspend
    </Button>
  );
}

export function IdentityDecision({ userId }: { userId: string }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [asking, setAsking] = React.useState(false);
  const [reason, setReason] = React.useState("");

  function decide(status: "verified" | "rejected") {
    if (status === "rejected" && !reason.trim()) {
      toast.error("Say what was wrong with the document — they have to fix it.");
      return;
    }

    startTransition(async () => {
      const result = await setIdentityStatusAction({ userId, status, reason });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setAsking(false);
      setReason("");
      toast.success(status === "verified" ? "Identity verified." : "Rejected, and they were told why.");
      router.refresh();
    });
  }

  if (asking) {
    return (
      <div className="w-full space-y-2">
        <Textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="What was wrong with the document?"
          aria-label="Reason for rejection"
        />
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => decide("rejected")}>
            {pending ? "Sending…" : "Confirm rejection"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        disabled={pending}
        onClick={() => decide("verified")}
        leadingIcon={<BadgeCheck aria-hidden />}
      >
        {pending ? "Approving…" : "Approve"}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        className="text-danger-fg"
        disabled={pending}
        onClick={() => setAsking(true)}
        leadingIcon={<X aria-hidden />}
      >
        Reject
      </Button>
    </div>
  );
}

/**
 * Deleting an account for good.
 *
 * There was no way to remove one from the console at all — it meant SQL
 * against production, which leaves half an account behind as easily as not:
 * a profile with no login, identity documents in a private bucket belonging
 * to nobody, an application queued for somebody who no longer exists.
 *
 * A MODAL, not a panel inside the card. The first version expanded in place
 * and stretched the actions column, pushing Suspend and Message into a
 * full-width stack — the page rearranging itself around a destructive
 * question.
 *
 * CENTRED WITH FLEX rather than with inset/margin tricks: `inset-0` plus
 * `items-center justify-center` centres in both axes with no breakpoint
 * involved, so it behaves identically on a phone, where a 24rem panel inside
 * 1rem of padding is the whole screen anyway.
 *
 * I claimed in an earlier commit that the `sm:` variants were missing from
 * the generated stylesheet. That was wrong. `grep -c 'sm\:max-w-md'` through
 * a shell eats the backslash and searches for `sm:max-w-md`, which CSS
 * escapes as `sm\:max-w-md` — so the count came back zero for classes that
 * are present. `grep -F` finds every one of them in the production bundle.
 * The same escaping mistake was made on this project once before, with
 * `lg\:block`, and noted at the time. The dialog stretching edge to edge was
 * a dev server serving a half-built stylesheet, not a missing utility.
 *
 * The email has to be typed. A confirm button is pressed by reflex; typing
 * the address is hard to do against the wrong person by accident, and the
 * server checks it against the record rather than trusting the screen.
 *
 * The server refuses outright for any admin, and for anyone holding
 * bookings, payments, payouts or listings — deleting a person does not
 * delete the money that moved, it orphans it. Those accounts get suspended
 * instead, and the error says so.
 */
export function DeleteAccountButton({ userId, email }: { userId: string; email: string }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [open, setOpen] = React.useState(false);
  const [typed, setTyped] = React.useState("");

  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Never leave a half-typed address behind for next time.
        if (!next) setTyped("");
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="sm" className="text-danger-fg">
          <Trash2 className="size-4" aria-hidden />
          Delete account
        </Button>
      </Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 animate-fade-in" />

        {/* pointer-events-none so a click on the dim area still reaches the
            overlay and closes the dialog; the panel turns them back on. */}
        <Dialog.Content className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="pointer-events-auto w-full max-w-sm overflow-y-auto rounded-2xl border border-border bg-surface p-5 shadow-e3"
            style={{ maxHeight: "85vh" }}
          >
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-danger-bg">
                <Trash2 className="size-4 text-danger-fg" aria-hidden />
              </span>
              <div className="min-w-0">
                <Dialog.Title className="text-h3 text-fg">Delete this account?</Dialog.Title>
                <Dialog.Description className="mt-1 text-body-sm text-fg-muted">
                  Removes the login, profile, identity documents and photos. This cannot be undone.
                </Dialog.Description>
              </div>
            </div>

            <p className="mt-4 text-body-sm text-fg">
              Type <strong className="break-all">{email}</strong> to confirm.
            </p>

            <div className="mt-2">
              <Input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={email}
                autoComplete="off"
                aria-label="Type the account's email address to confirm"
              />
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Dialog.Close asChild>
                <Button variant="ghost" size="sm" disabled={pending}>
                  Cancel
                </Button>
              </Dialog.Close>
              <Button
                variant="danger"
                size="sm"
                disabled={pending || !matches}
                onClick={() =>
                  startTransition(async () => {
                    const result = await deleteUserAccountAction({
                      userId,
                      confirmEmail: typed.trim(),
                    });

                    if (!result.ok) {
                      toast.error("Not deleted", { description: result.error });
                      return;
                    }

                    setOpen(false);
                    toast.success("Account deleted", { description: `${email} no longer exists.` });
                    router.push("/admin/users");
                    router.refresh();
                  })
                }
              >
                {pending ? "Deleting…" : "Delete permanently"}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
