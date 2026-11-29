export const planLimits = {
  free: {
    label: 'Free',
    noteCharacters: 25000,
    flashcardsPerImport: 25,
    cleanupModes: ['format']
  },
  pro: {
    label: 'Pro',
    noteCharacters: 50000,
    flashcardsPerImport: 50,
    cleanupModes: ['format', 'clarify']
  },
  max: {
    label: 'Max',
    noteCharacters: 100000,
    flashcardsPerImport: 75,
    cleanupModes: ['format', 'clarify', 'context']
  }
};

export function activeTier(plan, status, accessUntil, now = Date.now()) {
  return (plan === 'pro' || plan === 'max') && status === 'active' && accessUntil > now
    ? plan
    : 'free';
}

export function subscriptionTier(subscription, now = Date.now()) {
  return activeTier(
    subscription?.plan,
    subscription?.status,
    subscription?.accessUntil?.toMillis?.(),
    now
  );
}
