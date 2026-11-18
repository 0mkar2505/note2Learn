import { getServices } from './firebase.js';

export async function observeUser(onChange, onError) {
  const { auth, authSDK } = await getServices();
  return authSDK.onAuthStateChanged(auth, onChange, onError);
}

export async function register(name, email, password) {
  const { auth, authSDK } = await getServices();
  const { user } = await authSDK.createUserWithEmailAndPassword(auth, email, password);

  try {
    await authSDK.updateProfile(user, { displayName: name });
  } catch {}
  return user;
}

export async function login(email, password) {
  const { auth, authSDK } = await getServices();
  return authSDK.signInWithEmailAndPassword(auth, email, password);
}

export async function logout() {
  const { auth, authSDK } = await getServices();
  return authSDK.signOut(auth);
}

export async function resetPassword(email) {
  const { auth, authSDK } = await getServices();
  return authSDK.sendPasswordResetEmail(auth, email);
}
