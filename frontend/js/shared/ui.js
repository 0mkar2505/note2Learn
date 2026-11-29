export function showMessage(element, text, kind = 'error') {
  element.textContent = text;
  element.dataset.kind = kind;
  element.hidden = !text;
}

export function fadeIn(element, duration = 180) {
  if (!element || typeof element.animate !== 'function') return;
  const view = element.ownerDocument.defaultView;
  if (view.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  element.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration,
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

export function element(document, tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

export function fillOptions(select, placeholder, items, selected = select.value) {
  select.replaceChildren();
  for (const [value, label] of [
    ['', placeholder],
    ...items.map(item => [item.id, item.name])
  ]) {
    const option = select.ownerDocument.createElement('option');
    option.textContent = label;
    option.value = value;
    select.append(option);
  }
  if (items.some(item => item.id === selected)) select.value = selected;
}

export function fillSubjectOptions(
  select,
  placeholder,
  subjects,
  selected = select.value
) {
  const sorted = [...subjects].sort((a, b) => a.subjectName.localeCompare(b.subjectName));
  const items = sorted.map(subject => ({ id: subject.id, name: subject.subjectName }));
  fillOptions(select, placeholder, items, selected);
}

export function bindSubjectLink(link, select) {
  if (!link || !select) return;
  const original = link.href;
  function update() {
    const url = new URL(original);
    if (select.value) url.searchParams.set('subject', select.value);
    link.href = url.href;
  }
  select.addEventListener('change', update);
  link.addEventListener('click', update);
  update();
}
