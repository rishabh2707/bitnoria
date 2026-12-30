-- Firebase ID tokens carry no `role` claim unless a Firebase Cloud Function adds one
-- (which needs the paid Blaze plan), so Supabase runs signed-in Firebase requests as `anon`.
--
-- Let the per-user policies apply to `anon` too. This stays safe: Supabase rejects any JWT
-- whose signature it can't verify against the registered Firebase project, and
-- public.firebase_uid() only returns a UID for a token issued for bitnoria-41065.
-- Signed-out visitors (no Firebase token) get null and match nothing.
--
-- If the role claim is added later, these policies keep working unchanged.

grant select, insert, update on public.users to anon;
grant insert, update, delete on public.ratings to anon;

alter policy "Users can view their own profile"   on public.users   to anon, authenticated;
alter policy "Users can create their own profile" on public.users   to anon, authenticated;
alter policy "Users can update their own profile" on public.users   to anon, authenticated;

alter policy "Users can add their own ratings"    on public.ratings to anon, authenticated;
alter policy "Users can update their own ratings" on public.ratings to anon, authenticated;
alter policy "Users can delete their own ratings" on public.ratings to anon, authenticated;
