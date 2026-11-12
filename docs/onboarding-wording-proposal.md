# Host onboarding: categories and wording

Read against 35 screenshots of Booking.com's partner flow (`picture for
booking/`). This proposes changes to **what we ask and how we word it** —
not how it looks. Nothing here copies their branding, assets or copy
verbatim; where their phrasing is simply better structured, the structure is
what is borrowed and the words are ours.

Ordered by how much each would change a host's experience. Nothing is
implemented yet.

---

## 1. Say what the commission buys, where it is deducted

**Theirs.** On the pricing step, in one block:

> Price guests pay US$60.00 — *including taxes, commission and charges*
> **15.00% commission**
> ✓ 24/7 help in your language
> ✓ Save time with automatically confirmed bookings
> ✓ We promote your place on Google
> **US$51.00 Your earnings (including taxes)**

**Ours.** The pricing table has a "YOU RECEIVE" column and the number simply
appears, smaller than the one above it. Nothing says why.

**Proposed.** Keep our table, and under it state the fee with what it pays
for. This is the moment a host feels the cut, and it is the only moment the
answer will be read:

> **₦85,000** a night is what a guest pays
> **12% platform fee** — covers card processing and chargebacks, holding
> the money until check-in so neither side can be cheated, payout to your
> bank within 24 hours of check-in, and a person to call when something
> goes wrong.
> **₦74,800 reaches you**

The three bullets must be true and ours, not theirs. We should not claim
24/7 support we do not staff.

---

## 2. Ask questions, do not label fields

Their capacity step reads as a conversation — every field is a question:

| Theirs | Ours |
|---|---|
| How many guests can stay in this apartment? | Max adults |
| How many bathrooms are there in this apartment? | Bathrooms |
| How big is this apartment? *(optional)* | Size (sqm) |
| Is smoking allowed in this apartment? | *(a toggle on another step)* |

**Proposed.** Reword every numeric field in Capacity as a question, and move
the three house rules (smoking, pets, parties) next to the rooms they
describe rather than onto a separate screen. A host answering "how many
bathrooms" is already picturing the place; asking about smoking three steps
later means picturing it again.

---

## 3. Price plans, not loose percentages

**Theirs.** Three named plans, each stating its two consequences as
sentences:

> **Non-refundable rate plan**
> ✓ Guests will pay 10% less than the standard rate
> ✓ Guests cannot cancel their bookings for free at any time
>
> **Weekly rate plan**
> ✓ Guests will pay 15% less when they book at least 7 nights
> ✓ Guests can cancel for free up to 1 day before arrival

**Ours.** `weeklyDiscountPct` and `monthlyDiscountPct` as two number inputs,
and `cancellationTier` as a separate choice. A host sets 8% without being
told what it means for a guest, and never sees the two interact.

**Proposed.** Present each discount as a plan with its consequences written
out, generated from the numbers the host picks:

> **Weekly rate** — 8% off
> A guest booking 7 nights or more pays ₦78,200 a night instead of ₦85,000.
> Your cancellation policy still applies: free cancellation up to 48 hours
> before check-in.

Same data, same fields. The host finally sees what they have agreed to.

---

## 4. A step we do not have at all: languages

**Theirs.** "What languages do you or your staff speak?" — English, French,
Italian, Russian, Spanish, plus "Add additional languages".

**Ours.** Nothing. A guest cannot tell whether the host speaks their
language.

**Proposed.** Add it, with a list that fits this market rather than theirs:

> English · Nigerian Pidgin · Hausa · Igbo · Yoruba · French · Arabic ·
> Add another

This is one of the clearest places to be better than them rather than equal:
their list is useless in Lagos, and Pidgin is the common language of
hospitality here.

---

## 5. Price by group size, not a surcharge above a threshold

**Theirs.** Occupancy pricing stated as a discount:

> Occupancy 2 → guests pay US$60.00
> Occupancy 1 → guests pay US$54.00

**Ours.** `extraGuestFeeMinor` charged above `extraGuestAfter` — the same
arithmetic expressed as a penalty.

**Proposed.** Keep the fields, flip the presentation. "A guest travelling
alone pays ₦76,500" reads as a kindness; "₦8,500 extra per guest above 2"
reads as a trap, and guests say so in reviews.

Also missing entirely: **children**. Theirs has "Children stay for free"
and age-banded pricing. Ours has `maxChildren` and no price rule, so a host
either absorbs it or argues at the door.

---

## 6. An escape hatch on every list

Three of their screens offer one:

- "I don't see my property type on the list" → *"That's ok — choose the
  category most similar to your property. We use it to help guests find
  you."*
- "Can't see your amenities?" → *"You can add more after you complete
  registration."*

**Ours.** Property type has no escape hatch. Amenities now has one, and it
is better than theirs — a host adds the missing amenity **now** rather than
being told to come back later.

**Proposed.** Add the property-type escape hatch with our own answer, and
keep beating them on deferral: anywhere their copy says *"after you complete
registration"*, we should do it on the spot.

---

## 7. State the reason before asking for documents

Their verification step opens with:

> In order to comply with various legal and regulatory requirements, we need
> to collect and verify some information about you and your property.

Ours asks for a national ID, both sides and a selfie, with the reassurance
placed *below* the upload tiles. The reason should come first — it is what
makes somebody willing to photograph their ID at all.

---

## 8. Smaller wording fixes

| Step | Now | Proposed |
|---|---|---|
| Amenities | "Something else?" | "Does your place offer something not on this list?" |
| Photos | "Add your photos" | "Show guests what they are booking" |
| Payout | *(no timing stated)* | "Paid to your bank within 24 hours of check-in." Theirs says the 15th of the following month; paying faster is a real advantage and we should say it |
| Review | "Submit for review" | Keep. It is accurate and theirs is vaguer |

---

## What NOT to copy

- **Their invented statistics.** "You're 91% more likely to get bookings
  with the pre-selected cancellation policy" appears beside the option they
  want chosen. We have no such data, and inventing it to steer hosts toward
  the policy that suits us would be a lie told at scale.
- **Their blue, their logo, their wording verbatim.**
- **"Children stay for free" as a default.** Offer the setting; do not
  pre-tick it on a host's behalf.

---

## Suggested order

1. Commission explanation (biggest trust gain, smallest change)
2. Capacity as questions + house rules moved in
3. Languages step
4. Rate plans written as consequences
5. Group-size pricing flipped, children added
6. Property-type escape hatch
7. Verification reason first
