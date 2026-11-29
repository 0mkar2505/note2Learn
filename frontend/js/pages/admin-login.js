import { login, observeUser } from '../../../api/auth.js';
import { billing } from '../../../api/billing.js';
import { friendlyError, showMessage } from '../shared/ui.js';
import { validateEmail } from '../shared/validation.js';

const form = document.querySelector('#admin-form');
const message = document.querySelector('#admin-message');
const submit = document.querySelector('#admin-submit');
let version = 0;
let submitting = false;

async function checkOwner(user) {
  const current = ++version;
  if (!user) return;
  try {
    const allowed = await billing.isOwner(user.uid);
    if (current !== version) return;
    if (allowed) {
      window.location.replace('./owner.html');
    } else {
      showMessage(message, 'This account does not have admin access.');
    }
  } catch {
    if (current === version)
      showMessage(message, 'Could not verify admin access. Try again.');
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting) return;
  version++;
  submitting = true;
  submit.disabled = true;
  showMessage(message, '');
  try {
    const email = validateEmail(form.elements.email.value);
    const password = form.elements.password.value;
    const { user } = await login(email, password);
    form.elements.password.value = '';
    await checkOwner(user);
  } catch (error) {
    showMessage(message, friendlyError(error));
  } finally {
    submitting = false;
    submit.disabled = false;
  }
});

window.addEventListener('pageshow', event => {
  if (event.persisted) window.location.reload();
});

observeUser(
  user => {
    if (!submitting) checkOwner(user);
  },
  error => showMessage(message, friendlyError(error))
).catch(error => showMessage(message, friendlyError(error)));
