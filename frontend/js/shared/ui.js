export function showMessage(element, text, kind = 'error') {
  element.textContent = text;
  element.dataset.kind = kind;
  element.hidden = !text;
}

export function fadeIn(element) {
  if (!element || typeof element.animate !== 'function') return;
  const view = element.ownerDocument.defaultView;
  if (view.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  element.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 180,
    easing: 'ease-out'
  });
}

export function friendlyError(error) {
  const messages = {
    'auth/invalid-credential': 'The email or password is incorrect. Please try again.',
    'auth/user-not-found': 'The email or password is incorrect. Please try again.',
    'auth/wrong-password': 'The email or password is incorrect. Please try again.',
    'auth/email-already-in-use': 'An account already uses this email. Sign in instead.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/weak-password':
      'Choose a stronger password that meets your account requirements.',
    'auth/password-does-not-meet-requirements':
      'Your password does not meet the configured Firebase password policy.',
    'auth/too-many-requests':
      'Too many attempts. Please wait a little before trying again.',
    'auth/network-request-failed':
      'Unable to connect. Check your internet connection and try again.',
    'auth/operation-not-allowed':
      'Email/password sign-in must be enabled in Firebase Authentication.',
    'auth/unauthorized-domain':
      'This address needs to be added to Firebase Authentication’s authorized domains.',
    'permission-denied':
      'Profile access is blocked. Publish this project’s firestore.rules in Firebase, then retry.',
    unavailable: 'Firestore could not be reached. Check your connection and retry.'
  };
  if (messages[error.code]) return messages[error.code];
  if (error instanceof TypeError)
    return 'The connection could not load. Check your internet connection and reload the page.';
  if (!error.code && error.message) return error.message;
  return 'Something went wrong. Please try again.';
}
