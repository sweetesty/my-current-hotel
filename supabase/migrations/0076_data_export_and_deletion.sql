-- =============================================================================
-- 0076 — The privacy page's two controls did nothing
--
-- "Download your data" and "Delete my account" both awaited setTimeout(600)
-- and then announced success:
--
--     "We will email a download link within 30 days"
--     "Your account closes in 30 days. Sign in before then to cancel."
--
-- Neither recorded anything. These are not ordinary unfinished buttons: they
-- are the two rights a privacy page exists to deliver, and telling somebody
-- their account is scheduled for deletion when nothing is scheduled is worse
-- than offering no button at all — they stop asking.
--
-- TWO PIECES HERE:
--
--   export_my_data()        assembles everything we hold about the caller and
--                           returns it. Not a 30-day promise — the data is in
--                           one database and can be handed over immediately.
--
--   request_account_deletion()  marks the account pending_deletion with a date
--                           and leaves a 30-day window to change their mind.
--
-- WHY DELETION IS A REQUEST, NOT A DELETE. Bookings carry financial and tax
-- records that outlive an account: a stay somebody paid for is evidence in a
-- chargeback, and the ledger must still balance. The account is closed and the
-- profile anonymised; the money records stay. That is what the law expects and
-- what the page should have said in the first place.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Everything we hold about you
-- -----------------------------------------------------------------------------
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_out jsonb;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  /**
   * Scoped to auth.uid() in every branch, with no parameter.
   *
   * A function that exports "a user's" data and takes an id is one missing
   * check away from exporting anybody's. There is no id to pass.
   */
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (
      select to_jsonb(p) - 'id'
        from public.profiles p where p.id = v_uid
    ),
    'roles', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'role', ur.role, 'granted_at', ur.granted_at, 'revoked_at', ur.revoked_at)), '[]'::jsonb)
        from public.user_roles ur where ur.user_id = v_uid
    ),
    'bookings', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'reference', b.booking_ref,
               'status', b.status,
               'payment_status', b.payment_status,
               'check_in', b.check_in,
               'check_out', b.check_out,
               'guests', b.adults + b.children,
               'total_minor', b.total_minor,
               'currency', b.charge_currency,
               'price_breakdown', b.price_breakdown,
               'booked_at', b.created_at)), '[]'::jsonb)
        from public.bookings b where b.guest_id = v_uid
    ),
    'payments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'reference', pay.provider_reference,
               'status', pay.status,
               'amount_minor', pay.amount_minor,
               'currency', pay.currency,
               'card_last4', pay.card_last4,
               'paid_at', pay.paid_at)), '[]'::jsonb)
        from public.payments pay
        join public.bookings b on b.id = pay.booking_id
       where b.guest_id = v_uid
    ),
    'reviews', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'rating', r.rating_overall, 'body', r.body,
               'status', r.status, 'submitted_at', r.submitted_at)), '[]'::jsonb)
        from public.reviews r where r.author_id = v_uid
    ),
    'messages', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'thread_id', m.thread_id, 'body', m.body_redacted,
               'sent_at', m.created_at)), '[]'::jsonb)
        from public.messages m where m.sender_id = v_uid
    ),
    'wishlists', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'name', w.name, 'created_at', w.created_at)), '[]'::jsonb)
        from public.wishlists w where w.user_id = v_uid
    ),
    'notification_preferences', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'event', np.event_key, 'channel', np.channel, 'enabled', np.enabled)), '[]'::jsonb)
        from public.notification_preferences np where np.user_id = v_uid
    )
  ) into v_out;

  return v_out;
end;
$$;

comment on function public.export_my_data is
  'Everything we hold about the caller, as JSON. No parameter: the only '
  'account it can export is the one making the request.';

revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- -----------------------------------------------------------------------------
-- Closing an account
-- -----------------------------------------------------------------------------
create or replace function public.request_account_deletion(p_cancel boolean default false)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_when timestamptz;
  v_live int;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  perform set_config('app.privileged', 'on', true);

  if p_cancel then
    update public.profiles
       set account_status = 'active', deleted_at = null
     where id = v_uid;

    perform set_config('app.privileged', 'off', true);
    return null;
  end if;

  /**
   * A stay that has not happened yet blocks closure.
   *
   * Deleting an account out from under a confirmed booking leaves a host
   * expecting a guest who no longer exists, and a guest with no way to reach
   * them. Cancel or complete it first — which also forces the refund rules to
   * be applied rather than sidestepped.
   */
  select count(*) into v_live
    from public.bookings b
   where b.guest_id = v_uid
     and b.status in ('hold','pending_host','pending_payment','confirmed','in_stay');

  if v_live > 0 then
    perform set_config('app.privileged', 'off', true);
    raise exception 'you have % booking(s) still live — cancel them first', v_live
      using errcode = 'P0001';
  end if;

  v_when := now() + interval '30 days';

  update public.profiles
     set account_status = 'pending_deletion',
         deleted_at = v_when
   where id = v_uid;

  perform set_config('app.privileged', 'off', true);

  return v_when;
end;
$$;

comment on function public.request_account_deletion is
  'Schedules account closure 30 days out, or cancels a pending one. Refuses '
  'while a booking is still live. Financial records survive closure — they '
  'are evidence in a dispute and the ledger has to keep balancing.';

revoke all on function public.request_account_deletion(boolean) from public, anon;
grant execute on function public.request_account_deletion(boolean) to authenticated;
