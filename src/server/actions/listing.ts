"use server";

import { revalidatePath } from "next/cache";

import { getSession } from "@/lib/auth/session";
import { savePayoutAccountAction } from "@/server/actions/payout-account";
import { saveListingDraftAction } from "@/server/actions/unit";
import { dispatchNotificationsNow } from "@/server/notifications/dispatch-now";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { DraftSchema, type Draft } from "@/lib/onboarding";

/**
 * Submitting a host onboarding draft.
 *
 * The wizard collected eleven steps and then called a setTimeout — so the
 * platform had no way to acquire supply at all. This is the write.
 *
 * The order matters, and it is:
 *   submit_identity_verification()  puts the documents in front of a reviewer
 *   apply_to_host()                 if they are not a host yet — then stop
 *   savePayoutAccountAction()       bank details, before the listing
 *   create_listing_from_draft()     the whole listing in ONE transaction
 *
 * Hosting is no longer self-granted (0092): an admin decides. So a guest
 * finishing this wizard is APPLYING, and their documents have to be filed
 * before that application is raised, or there is nothing to decide on.
 * create_listing_from_draft still refuses a caller without the host role,
 * which is why an applicant stops at the application and comes back once
 * they are approved — their draft is saved on the server meanwhile.
 */

export type SubmitListingResult =
  // `warning` covers a partial success: the listing was created but something
  // non-essential alongside it was not. Distinct from an error, because the
  // host must not be told to retry something that already worked.
  | { ok: true; slug: string; propertyId: string; warning?: string }
  /**
   * applied: not a failure. The person is not a host yet, so finishing the
   * wizard raised an application instead of a listing. The screen must say so
   * in those terms — a red "we could not submit" reads as their mistake when
   * they have just done everything right.
   */
  | { ok: false; applied?: true; error: string };

export async function submitListingAction(draft: Draft): Promise<SubmitListingResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to submit your listing." };

  /**
   * Re-validated on the SERVER.
   *
   * The wizard validates each step as it goes, but that is a courtesy to the
   * host — a draft arriving here could have been assembled by anything. The
   * same schema runs again because client validation is a user-experience
   * feature, never a control.
   */
  const parsed = DraftSchema.safeParse(draft);
  if (!parsed.success) {
    return { ok: false, error: "Some details are missing. Go back and complete every step." };
  }

  const limit = await rateLimit("upload:sign", session.userId);
  if (!limit.success) {
    return { ok: false, error: "Too many submissions. Wait a moment and try again." };
  }

  const supabase = await createClient();

  /**
   * The person-level answers, onto the profile.
   *
   * create_listing_from_draft ignores the aboutYou block entirely — it
   * writes the property and nothing else — so the languages a host just
   * picked would have gone nowhere, and the phone they typed would be asked
   * for again on their next listing. A field that does not persist is worse
   * than no field: it takes someone's time and returns nothing.
   *
   * Deliberately not fatal. A profile that failed to update is recoverable
   * from settings; a listing discarded over it is not.
   */
  if (parsed.data.aboutYou) {
    const { error: profileError } = await supabase
      .from("profiles")
      .update({
        languages: parsed.data.aboutYou.languages ?? [],
        phone_e164: parsed.data.aboutYou.phone ?? undefined,
        country_code: parsed.data.aboutYou.countryCode ?? undefined,
      })
      .eq("id", session.userId);

    if (profileError) {
      console.error("submitListingAction / profile:", profileError.message);
    }
  }

  /**
   * The identity documents, BEFORE anything else.
   *
   * They used to be submitted further down, after the host role was granted.
   * That ordering only worked while hosting was self-granted. Now that an
   * admin decides, the documents are the evidence that decision rests on —
   * so an applicant whose documents are still sitting in a bucket, unlinked
   * to any submission, gives the reviewer nothing to look at and guarantees
   * they are refused or ignored.
   *
   * Not fatal here either: review happens before a listing is approved, not
   * before it is created.
   */
  let identityWarning: string | undefined;

  const verification = parsed.data.verification;

  if (verification?.frontPath && !verification.alreadyVerified) {
    const folder = verification.frontPath.split("/").slice(0, -1).join("/");

    const { error: idError } = await supabase.rpc("submit_identity_verification", {
      p_document_country: verification.documentCountry ?? "NG",
      p_folder: folder,
    });

    if (idError) {
      console.error("submitListingAction / identity:", idError.message);
      identityWarning =
        "Your identity documents did not reach our reviewers. Upload them again from Settings — your listing cannot be approved without them.";
    }
  }

  /**
   * Not a host yet? Then finishing the wizard IS the application.
   *
   * This called become_host(), which 0092 deliberately made raise: hosting
   * used to be self-granted and is now an admin's decision. Nobody updated
   * this caller, so every person who was not already a host filled in twelve
   * steps, uploaded their identity documents, pressed Submit and got "We
   * could not enable hosting on your account" — a dead end, with no next
   * step offered, at the one moment they had finished the work. Not one host
   * application exists in the database, which is what that looks like from
   * the other side.
   *
   * Sending them off to a separate form to retype what they have just
   * entered would be its own insult. The draft stays saved on the server, so
   * once an admin approves them they come back and submit in one tap.
   */
  if (!session.isHost) {
    const { error: applyError } = await supabase.rpc("apply_to_host", {
      p_about: parsed.data.aboutYou?.bio ?? undefined,
      p_property_summary: parsed.data.description?.summary ?? parsed.data.description?.title ?? undefined,
    });

    /**
     * An existing pending application is not an error.
     *
     * Pressing Submit twice while waiting must read as "still with us", not
     * as a failure — they have done nothing wrong and there is nothing for
     * them to fix.
     */
    const alreadyApplied =
      applyError && /already|pending|exists/i.test(applyError.message);

    if (applyError && !alreadyApplied) {
      console.error("submitListingAction / apply_to_host:", applyError.message);
      return {
        ok: false,
        error:
          "We could not send your application to host. Your answers are saved — please try again in a moment.",
      };
    }

    /**
     * Keep the draft on the SERVER before promising it is kept.
     *
     * The message below says everything they entered is saved. That was not
     * true: the wizard only writes to the server on Save & exit, so somebody
     * who filled in twelve steps and pressed Submit had their work in
     * localStorage and nowhere else — one cleared cache, one different
     * phone, and it was gone. listing_drafts was empty while the screen said
     * otherwise.
     *
     * Saying something reassuring is not the same as making it true.
     */
    /**
     * Send what the application just queued.
     *
     * The outbox is filled by triggers and drained by a dispatcher, and the
     * only callers of that dispatcher were admin actions — so an applicant
     * got a row in notification_outbox with sent_at null and no email at
     * all. The cron that would have drained it was removed, deliberately, so
     * the write path has to send its own.
     */
    await dispatchNotificationsNow();

    const saved = await saveListingDraftAction(parsed.data, "review");

    if (!saved.ok) {
      console.error("submitListingAction / draft:", saved.error);
      return {
        ok: false,
        applied: true,
        error:
          "Your application to host is with us. We could not save this listing to your account though — keep this tab open, or press Save & exit, until an admin approves you.",
      };
    }

    return {
      ok: false,
      applied: true,
      error:
        "Your application to host is with us. Everything you have entered is saved — once an admin approves you, come back here and submit in one tap. We will email you either way.",
    };
  }

  /**
   * The payout account, BEFORE the listing.
   *
   * create_listing_from_draft ignores the draft's payout block entirely — it
   * writes the property, translation, units, instances and amenities, and
   * nothing else. So a host completed twelve steps including their bank
   * details and those details went nowhere: `payout_accounts` had zero rows,
   * and no host on the platform could ever have been paid.
   *
   * Done first, and deliberately not fatal. A listing with no payout account
   * is recoverable — settlement holds the money and the host adds the account
   * from their settings. Refusing the whole listing because a bank code was
   * mistyped would discard eleven other steps of work.
   *
   * It must come after become_host above: savePayoutAccountAction requires
   * the host role.
   */
  let payoutWarning: string | undefined;

  if (parsed.data.payout?.accountNumber && parsed.data.payout.bankCode) {
    // Three fields only. The action resolves the real holder's name from the
    // bank and matches it against the verified identity — method and currency
    // are the wizard's concern, not the account's.
    const payout = await savePayoutAccountAction({
      bankCode: parsed.data.payout.bankCode,
      accountNumber: parsed.data.payout.accountNumber,
      accountName: parsed.data.payout.accountName ?? "",
    });

    if (!payout.ok) {
      console.error("submitListingAction / payout:", payout.error);
      payoutWarning = `Your listing was submitted, but we could not verify your payout account: ${payout.error} Add it again from Settings before your first guest checks in.`;
    }
  }

  const { data, error } = await supabase
    .rpc("create_listing_from_draft", { p_draft: parsed.data })
    .single();

  if (error || !data) {
    console.error("submitListingAction:", error?.message);
    return { ok: false, error: translate(error?.message) };
  }

  const property = data as { id: string; slug: string };

  /**
   * Attach the photos uploaded during the wizard.
   *
   * They could not be attached earlier: the property row did not exist, so
   * there was nothing for a property_photos row to reference, and the
   * ownership trigger in 0036 would have refused one. They were uploaded to
   * the host's own drafts folder as the host chose them — a wizard that holds
   * twelve photographs in memory until the final click loses all of them when
   * a tab closes.
   *
   * Done AFTER the listing exists and deliberately not inside it: a photo
   * failing to attach must not discard a complete listing. A listing with
   * missing photos is recoverable from the editor; a listing that vanished is
   * eleven steps of work gone.
   */
  /**
   * Amenities the curated list had no word for.
   *
   * create_listing_from_draft matches the draft's amenity keys against the
   * taxonomy and silently drops anything it does not recognise, which is
   * correct for keys and would throw these away. They go to their own table,
   * here, for the same reason the photos do: after the listing exists, so a
   * failure costs a chip rather than eleven steps of work.
   */
  const customAmenities = parsed.data.amenities?.custom ?? [];

  if (customAmenities.length > 0) {
    const { error: customError } = await supabase.from("property_custom_amenities").insert(
      customAmenities.map((label) => ({ property_id: property.id, label })),
    );

    if (customError) {
      console.error("submitListingAction / custom amenities:", customError.message);
    }
  }

  /**
   * The pricing rules and house rules, onto the rows that price a stay.
   *
   * create_listing_from_draft writes the property, its translation, units,
   * instances and amenities — and nothing from the pricing step beyond the
   * base rate and cleaning fee, and nothing from house rules at all. So a
   * host set a 15% weekly discount, ticked "children stay free" and said no
   * smoking, and every one of those answers was discarded on submit.
   *
   * Until 0107 there was nowhere to put them. There is now, and this is what
   * puts them there.
   *
   * Done after the listing exists, like the photos and custom amenities
   * above, and for the same reason: a failed update here costs a setting the
   * host can change from the editor, where discarding the listing would cost
   * them twelve steps.
   */
  const pricing = parsed.data.pricing;
  const availability = parsed.data.availability;

  if (pricing) {
    const { error: pricingError } = await supabase
      .from("units")
      .update({
        weekly_discount_pct: pricing.weeklyDiscountPct ?? 8,
        monthly_discount_pct: pricing.monthlyDiscountPct ?? 18,
        children_stay_free: pricing.childrenStayFree ?? false,
        single_guest_discount_pct: pricing.occupancyPricing1GuestDiscountPct ?? 0,
      })
      .eq("property_id", property.id);

    if (pricingError) {
      console.error("submitListingAction / pricing rules:", pricingError.message);
    }
  }

  if (availability) {
    /**
     * house_rules is jsonb and already read by the listing page, which falls
     * back to all-false when the column is empty — so a property with no
     * rules written looked identical to one that forbids everything.
     */
    const { error: rulesError } = await supabase
      .from("properties")
      .update({
        house_rules: {
          smoking: availability.smokingAllowed ?? false,
          parties: availability.partiesAllowed ?? false,
          children: availability.childrenAllowed ?? true,
          pets: availability.petsAllowed === "yes",
          petsOnRequest: availability.petsAllowed === "upon_request",
        },
      })
      .eq("id", property.id);

    if (rulesError) {
      console.error("submitListingAction / house rules:", rulesError.message);
    }
  }

  const files = parsed.data.photos?.files ?? [];

  if (files.length > 0) {
    const { error: photoError } = await supabase.from("property_photos").insert(
      files.map((file, index) => ({
        property_id: property.id,
        storage_path: file.path,
        width: file.width,
        height: file.height,
        sort_order: index,
        // Written at upload time, before the host has described anything.
        // jsonb keyed by locale, not a bare string — see 0035.
        alt_text: {},
      })),
    );

    if (photoError) {
      // Not a failure of the submission: the listing is created and under
      // review. Logged so it is visible, and surfaced as a warning rather
      // than an error the host cannot act on from this screen.
      console.error("submitListingAction / photos:", photoError.message);
      revalidatePath("/host/listings");
      return {
        ok: true,
        slug: property.slug,
        propertyId: property.id,
        warning: [
          identityWarning,
          payoutWarning,
          "Some photos did not attach. Add them from the listing editor.",
        ]
          .filter(Boolean)
          .join(" "),
      };
    }
  }

  /**
   * The saved draft has become a listing, so it stops being a draft.
   *
   * Left behind, /host/listings/new would resume it — and the host would
   * submit the same property a second time without realising. The local
   * copy is cleared by the wizard; this is the server one.
   */
  await supabase.from("listing_drafts").delete().eq("host_id", session.userId);

  revalidatePath("/host/listings");

  return {
    ok: true,
    slug: property.slug,
    propertyId: property.id,
    warning: [identityWarning, payoutWarning].filter(Boolean).join(" ") || undefined,
  };
}

/**
 * Database errors → something a host can act on.
 *
 * A raw Postgres message names our schema and helps nobody holding a
 * half-finished listing.
 */
function translate(message: string | undefined): string {
  if (!message) return "We could not submit your listing. Try again.";

  if (/not_a_host/i.test(message)) {
    return "Hosting is not enabled on your account yet. Refresh and try again.";
  }
  if (/incomplete_draft/i.test(message)) {
    return "Some required details are missing. Check the title, city and country.";
  }
  if (/unknown_property_type/i.test(message)) {
    return "That property type is no longer available. Choose another.";
  }
  if (/duplicate key|unique/i.test(message)) {
    return "A listing with that name already exists. Try a slightly different title.";
  }
  if (/42501|insufficient_privilege/i.test(message)) {
    return "Sign in again to submit your listing.";
  }
  return "We could not submit your listing. Try again.";
}
