import { createClient } from '@supabase/supabase-js';
import { getIdToken } from './firebase';

// The URL and publishable (anon) key are public by design; data access is controlled by Row Level Security.
const url = import.meta.env.PUBLIC_SUPABASE_URL;
const key = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  throw new Error(
    'Missing PUBLIC_SUPABASE_URL or PUBLIC_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env and fill them in.',
  );
}

// Readers sign in with Firebase; Supabase verifies the Firebase ID token (Third-party Auth),
// and RLS identifies the reader by its `sub` claim. Signed-out requests use the key alone.
export const supabase = createClient(url, key, { accessToken: getIdToken });
