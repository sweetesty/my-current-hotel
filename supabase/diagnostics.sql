-- =============================================================================
-- Diagnostics — run this in the SQL editor before the migrations.
--
-- Answers one question: is this database actually a Supabase project with its
-- auth schema intact?
-- =============================================================================

select
  current_database()                                        as database,
  current_user                                              as running_as,
  -- auth.users is created by Supabase. If this is false, either the schema was
  -- dropped or this is a plain Postgres instance, and 0002 cannot work as
  -- written because `profiles.id` is a foreign key onto it.
  to_regclass('auth.users') is not null                     as auth_users_exists,
  exists (select 1 from pg_namespace where nspname = 'auth')    as auth_schema_exists,
  exists (select 1 from pg_namespace where nspname = 'public')  as public_schema_exists,
  exists (select 1 from pg_namespace where nspname = 'app')     as app_schema_exists,
  exists (select 1 from pg_extension where extname = 'postgis') as postgis_installed,
  exists (select 1 from pg_extension where extname = 'btree_gist') as btree_gist_installed,
  (select count(*) from pg_tables where schemaname = 'public')  as public_tables;
