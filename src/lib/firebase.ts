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

isSupported().then((ok) => {
  if (ok) getAnalytics(app);
});

export const signInWithGoogle = () => signInWithPopup(auth, provider);
export const logOut = () => signOut(auth);
export const onUserChange = (cb: (user: User | null) => void) => onAuthStateChanged(auth, cb);
