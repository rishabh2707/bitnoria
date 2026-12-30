import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';

// Firebase web config is public by design; access is controlled by Auth authorized domains.
const firebaseConfig = {
  apiKey: 'AIzaSyA_sSMVI5wvD5Y12p9vT4hsxPBztkQSW6M',
  authDomain: 'bitnoria-41065.firebaseapp.com',
  projectId: 'bitnoria-41065',
  storageBucket: 'bitnoria-41065.firebasestorage.app',
  messagingSenderId: '340605406404',
  appId: '1:340605406404:web:d6a9a2cbe56ace66d68d91',
  measurementId: 'G-S1E2KHCEGZ',
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

// <html data-bn-auth="in|out"> drives the sign-in overlay on course pages. The localStorage
// hint lets SignInGate.astro set it before first paint, so pages don't flash locked/unlocked.
export const AUTH_HINT_KEY = 'bn-signed-in';

onAuthStateChanged(auth, (user) => {
  document.documentElement.dataset.bnAuth = user ? 'in' : 'out';
  if (user) localStorage.setItem(AUTH_HINT_KEY, '1');
  else localStorage.removeItem(AUTH_HINT_KEY);
});

isSupported().then((ok) => {
  if (ok) getAnalytics(app);
});

export const signInWithGoogle = () => signInWithPopup(auth, provider);
export const logOut = () => signOut(auth);
export const onUserChange = (cb: (user: User | null) => void) => onAuthStateChanged(auth, cb);

// The signed-in user's ID token (refreshed by Firebase when it nears expiry), or null.
export const getIdToken = async () => {
  await auth.authStateReady();
  return auth.currentUser ? auth.currentUser.getIdToken() : null;
};
