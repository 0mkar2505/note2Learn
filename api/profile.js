import { getServices } from './firebase.js';

export async function ensureProfile(user) {
  const { db, storeSDK } = await getServices();
  const reference = storeSDK.doc(db, 'users', user.uid);
  return storeSDK.runTransaction(db, async transaction => {
    const current = await transaction.get(reference);
    if (current.exists()) return current.data();
    const name = (user.displayName || 'Student').trim().slice(0, 80) || 'Student';
    const profile = {
      name,
      email: user.email,
      createdAt: storeSDK.serverTimestamp(),
      updatedAt: storeSDK.serverTimestamp()
    };
    transaction.set(reference, profile);
    return profile;
  });
}

export async function loadProfile(user) {
  const { db, storeSDK } = await getServices();
  const snapshot = await storeSDK.getDoc(storeSDK.doc(db, 'users', user.uid));
  return snapshot.exists() ? snapshot.data() : null;
}

export async function saveProfile(user, name) {
  const { db, storeSDK } = await getServices();
  const reference = storeSDK.doc(db, 'users', user.uid);
  await storeSDK.runTransaction(db, async transaction => {
    const current = await transaction.get(reference);
    transaction.set(reference, {
      name,
      email: user.email,
      createdAt: current.exists() ? current.data().createdAt : storeSDK.serverTimestamp(),
      updatedAt: storeSDK.serverTimestamp()
    });
  });
}
