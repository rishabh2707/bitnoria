import type { User } from 'firebase/auth';
import { supabase } from './supabase';

const SYNCED_KEY = 'bn-profile-synced';

// Copies the reader's Firebase profile into public.users, once per browser session.
export async function saveProfile(user: User) {
  if (sessionStorage.getItem(SYNCED_KEY) === user.uid) return;

  const { error } = await supabase.from('users').upsert({
    id: user.uid,
    email: user.email,
    display_name: user.displayName,
    photo_url: user.photoURL,
  });
  if (error) throw error;

  sessionStorage.setItem(SYNCED_KEY, user.uid);
}
