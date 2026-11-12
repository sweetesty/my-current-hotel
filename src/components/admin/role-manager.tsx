"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/form";
import { setUserRoleAction } from "@/server/actions/admin-roles";

/**
 * Appointing an admin.
 *
 * Nothing in the portal could do this — the only admin_super on the platform
 * was granted by a seed script, which is also why the demo account could not
 * be removed without stranding the site.
 *
 * Each role says what it can do, in terms of the actual consequence rather
 * than its name. "admin_finance" tells you nothing; "can refund a guest and
 * release a host's payout" tells you what you are handing over.
 */

const ROLES = [
  {
    key: "admin_support" as const,
    label: "Support",
    description: "Read accounts and bookings, and answer disputes. Cannot move money.",
  },
  {
    key: "admin_moderator" as const,
    label: "Moderator",
    description: "Approve, reject and suspend listings. Decide identity checks.",
  },
  {
    key: "admin_finance" as const,
    label: "Finance",
    description: "Refund a guest, release a payout, resolve a dispute, change fee rules.",
  },
  {
    key: "admin_super" as const,
    label: "Super admin",
    description: "Everything above, plus granting and revoking these roles.",
  },
];

export function RoleManager({
  userId,
  userName,
  roles,
  /** Whether the person looking at this may actually change anything. */
  canEdit,
  isSelf,
}: {
  userId: string;
  userName: string;
  roles: string[];
  canEdit: boolean;
  isSelf: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const [confirming, setConfirming] = React.useState<string | null>(null);

  function apply(role: string, grant: boolean) {
    setPending(role);

    void (async () => {
      const result = await setUserRoleAction({
        userId,
        role: role as (typeof ROLES)[number]["key"],
        grant,
      });
      setPending(null);
      setConfirming(null);

      if (!result.ok) {
        toast.error(result.error, { duration: 7000 });
        return;
      }

      toast.success(grant ? `${userName} is now ${role.replace("admin_", "")}.` : "Role revoked.");
      router.refresh();
    })();
  }

  return (
    <Card>
      <CardHeader
        title="Admin roles"
        description={
          isSelf
            ? "You cannot change your own roles — that is the protection against self-promotion."
            : canEdit
              ? "Only a super admin can grant these, and each one is audited."
              : "Only a super admin can change roles."
        }
      />
      <ul className="divide-y divide-border-subtle">
        {ROLES.map((role) => {
          const held = roles.includes(role.key);
          const isSuper = role.key === "admin_super";

          return (
            <li key={role.key} className="flex flex-wrap items-center gap-4 p-5">
              <div className="min-w-48 flex-1">
                <p className="flex items-center gap-2 text-body font-medium text-fg">
                  {isSuper && <ShieldCheck className="size-4 text-warning-fg" aria-hidden />}
                  {role.label}
                </p>
                <p className="text-body-sm text-fg-muted">{role.description}</p>

                {/*
                  * Super admin asks twice.
                  *
                  * It is the one role that can hand out every other role, so
                  * granting it by a misplaced click is how a platform loses
                  * control of itself.
                  */}
                {confirming === role.key && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <p className="w-full text-body-sm text-warning-fg">
                      {held
                        ? `Revoke super admin from ${userName}?`
                        : `Make ${userName} a super admin? They will be able to grant and revoke every role, including yours.`}
                    </p>
                    <Button size="sm" onClick={() => apply(role.key, !held)}>
                      Yes, {held ? "revoke" : "grant"} it
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                      Cancel
                    </Button>
                  </div>
                )}
              </div>

              <Switch
                checked={held}
                disabled={!canEdit || isSelf || pending === role.key}
                onCheckedChange={(next) => {
                  if (isSuper) {
                    setConfirming(role.key);
                    return;
                  }
                  apply(role.key, next === true);
                }}
                aria-label={role.label}
              />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
