-- =============================================================================
-- 0108 — create_quote reads the host's numbers
--
-- 0107 gave the settings somewhere to live. This is the half that makes them
-- mean something: until now create_quote applied a hardcoded 8% and 18%, and
-- counted children as full guests for the extra-guest charge whatever the
-- host had said.
--
-- PATCHED IN PLACE rather than re-declared. create_quote is 71KB of pricing
-- logic — nightly rates, calendar overrides, fee scopes, currency
-- conversion, taxes — and retyping it to change six lines is how a detail
-- goes missing. The two blocks are replaced by text and the result executed,
-- so every other line is provably identical to what ran a minute ago.
--
-- A guard follows: if either replacement does not match, nothing is applied
-- and the migration fails loudly. A silent no-op here would leave the
-- settings looking wired up and still doing nothing, which is the exact
-- failure this is fixing.
-- =============================================================================

do $migration$
declare
  v_def  text;
  v_new  text;
  v_from text;
  v_to   text;
begin
  select pg_get_functiondef(oid) into v_def
    from pg_proc where proname = 'create_quote';

  if v_def is null then
    raise exception 'create_quote not found';
  end if;

  v_new := v_def;

  -- ---------------------------------------------------------- discount --
  v_from := '  if nights >= 28 then' || chr(10) ||
            '    discount := round(room_subtotal * 0.18);' || chr(10) ||
            '  elsif nights >= 7 then' || chr(10) ||
            '    discount := round(room_subtotal * 0.08);' || chr(10) ||
            '  end if;';

  v_to := '  -- The host''s own percentages (0107). These were 0.18 and 0.08,' || chr(10) ||
          '  -- hardcoded, so whatever a host typed into the wizard was ignored' || chr(10) ||
          '  -- and a host who wanted no discount gave 8% anyway.' || chr(10) ||
          '  discount := app.quote_discount_minor(u, room_subtotal, nights);';

  if position(v_from in v_new) = 0 then
    raise exception 'discount block not found — create_quote has changed shape';
  end if;

  v_new := replace(v_new, v_from, v_to);

  -- ------------------------------------------------------- extra guest --
  v_from := '  if u.extra_guest_fee_minor is not null' || chr(10) ||
            '     and u.extra_guest_after is not null' || chr(10) ||
            '     and guests > u.extra_guest_after then' || chr(10) ||
            '    extra_guest := u.extra_guest_fee_minor * (guests - u.extra_guest_after) * nights;' || chr(10) ||
            '  end if;';

  v_to := '  -- "Children stay free" means they are not counted toward the' || chr(10) ||
          '  -- extra-guest charge. The setting existed on the form and changed' || chr(10) ||
          '  -- no price, so a family of four was billed as four adults.' || chr(10) ||
          '  declare' || chr(10) ||
          '    charged int := case when coalesce(u.children_stay_free, false)' || chr(10) ||
          '                        then p_adults else guests end;' || chr(10) ||
          '  begin' || chr(10) ||
          '    if u.extra_guest_fee_minor is not null' || chr(10) ||
          '       and u.extra_guest_after is not null' || chr(10) ||
          '       and charged > u.extra_guest_after then' || chr(10) ||
          '      extra_guest := u.extra_guest_fee_minor * (charged - u.extra_guest_after) * nights;' || chr(10) ||
          '    end if;' || chr(10) ||
          '  end;';

  if position(v_from in v_new) = 0 then
    raise exception 'extra-guest block not found — create_quote has changed shape';
  end if;

  v_new := replace(v_new, v_from, v_to);

  execute v_new;
end
$migration$;

comment on function public.create_quote is
  'Prices a stay. Long-stay discounts and the children-stay-free rule come '
  'from the unit the host configured; they were hardcoded until 0107/0108, '
  'so the pricing step collected numbers nothing read.';
