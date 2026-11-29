import { getServices } from './firebase.js';
import { subscriptionTier } from './plan-limits.js';

export function hasProAccess(subscription, now = Date.now()) {
  return subscriptionTier(subscription, now) !== 'free';
}

function subscriptionUid(value) {
  const uid = value.trim();
  if (!uid || uid.length > 128 || uid.includes('/') || uid === '.' || uid === '..')
    throw new Error('Enter the Firebase User UID for the subscription.');
  return uid;
}

export function createBillingRepository(provideServices = getServices) {
  function watchDocument(collection, uid, onChange, onError) {
    let stopped = false;
    let unsubscribe;
    provideServices()
      .then(({ db, storeSDK: sdk }) => {
        if (stopped) return;
        unsubscribe = sdk.onSnapshot(
          sdk.doc(db, collection, uid),
          snapshot => {
            if (!stopped) onChange(snapshot.data() ?? null);
          },
          error => {
            if (!stopped) onError(error);
          }
        );
      })
      .catch(error => {
        if (!stopped) onError(error);
      });
    return () => {
      stopped = true;
      unsubscribe?.();
    };
  }

  async function isOwner(uid) {
    const { db, storeSDK: sdk } = await provideServices();
    const snapshot = await sdk.getDocFromServer(sdk.doc(db, 'platformOwners', uid));
    return snapshot.data()?.enabled === true;
  }

  function watchOwner(uid, onChange, onError) {
    return watchDocument(
      'platformOwners',
      uid,
      data => onChange(data?.enabled === true),
      onError
    );
  }

  function watchSubscription(uid, onChange, onError) {
    let expiry;
    const stop = watchDocument(
      'subscriptions',
      uid,
      subscription => {
        clearTimeout(expiry);
        function publish() {
          const tier = subscriptionTier(subscription);
          const pro = tier !== 'free';
          if (pro) {
            const remaining = subscription.accessUntil.toMillis() - Date.now();
            expiry = setTimeout(publish, Math.max(1, Math.min(remaining, 2147483647)));
          }
          onChange(subscription, pro, tier);
        }
        publish();
      },
      error => {
        clearTimeout(expiry);
        onError(error);
      }
    );
    return () => {
      clearTimeout(expiry);
      stop();
    };
  }

  async function saveSubscription(values, editing = false) {
    const uid = subscriptionUid(values.uid);
    const email = values.email.trim();
    const date = new Date(values.accessUntil);
    if (!Number.isFinite(date.getTime()))
      throw new Error('Choose a valid access end date and time.');
    if (!['active', 'inactive'].includes(values.status))
      throw new Error('Choose a valid subscription status.');
    const plan = values.plan ?? 'pro';
    if (!['pro', 'max'].includes(plan)) throw new Error('Choose Pro or Max.');
    if (email.length > 254) throw new Error('Keep the email within 254 characters.');
    const { db, storeSDK: sdk } = await provideServices();
    const ref = sdk.doc(db, 'subscriptions', uid);
    const data = {
      plan,
      status: values.status,
      accessUntil: sdk.Timestamp.fromDate(date),
      email
    };
    if (editing) {
      await sdk.updateDoc(ref, data);
    } else {
      await sdk.runTransaction(db, async transaction => {
        if ((await transaction.get(ref)).exists())
          throw new Error(
            'This account already has a subscription. Use Edit on its existing row.'
          );
        transaction.set(ref, data);
      });
    }
  }

  async function removeSubscription(value) {
    const uid = subscriptionUid(value);
    const { db, storeSDK: sdk } = await provideServices();
    await sdk.deleteDoc(sdk.doc(db, 'subscriptions', uid));
  }

  async function ownerReport(month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Choose a valid month.');
    const { db, storeSDK: sdk } = await provideServices();
    const [subscriptions, usage, profiles] = await Promise.all([
      sdk.getDocsFromServer(sdk.collection(db, 'subscriptions')),
      sdk.getDocsFromServer(
        sdk.query(sdk.collection(db, 'apiUsage'), sdk.where('month', '==', month))
      ),
      sdk.getDocsFromServer(sdk.collection(db, 'users')).catch(error => {
        if (error.code === 'permission-denied') return null;
        throw error;
      })
    ]);
    return {
      subscriptions: subscriptions.docs.map(doc => ({ ...doc.data(), uid: doc.id })),
      usage: usage.docs.map(doc => doc.data()).filter(row => row.service === 'Groq'),
      profiles:
        profiles?.docs.map(doc => {
          const { name, email } = doc.data();
          return { uid: doc.id, name, email };
        }) ?? null
    };
  }

  return {
    isOwner,
    watchOwner,
    watchSubscription,
    saveSubscription,
    removeSubscription,
    ownerReport
  };
}

export const billing = createBillingRepository();
