import { billing } from '../../../api/billing.js';
import { login, observeUser, register, resetPassword } from '../../../api/auth.js';
import { validateEmail, validateName, validatePassword } from '../shared/validation.js';
import { fadeIn, friendlyError, showMessage } from '../shared/ui.js';

const form = document.querySelector('#auth-form');
const message = document.querySelector('#auth-message');
const submit = document.querySelector('#submit-auth');
const tabs = [...document.querySelectorAll('[data-mode]')];
let mode = 'login';
let submitting = false;

function setMode(next) {
  mode = next;
  form.reset();
  showMessage(message, '');
  tabs.forEach(tab => {
    const selected = tab.dataset.mode === mode;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  form.setAttribute('aria-labelledby', mode === 'login' ? 'login-tab' : 'register-tab');
  document.querySelectorAll('[data-register]').forEach(group => {
    group.hidden = mode !== 'register';
    group.querySelector('input').disabled = mode !== 'register';
  });
  document.querySelector('#form-title').textContent =
    mode === 'login' ? 'Welcome back.' : 'Your next chapter starts here.';
  document.querySelector('#form-description').textContent =
    mode === 'login'
      ? 'Sign in to your personal study workspace.'
      : 'Create a space for everything you’re learning.';
  document.querySelector('#password').autocomplete =
    mode === 'login' ? 'current-password' : 'new-password';
  document.querySelector('#forgot-password').hidden = mode !== 'login';
  submit.textContent =
    mode === 'login' ? 'Sign in to your workspace' : 'Create your account';
  fadeIn(form);
}

window.addEventListener('pageshow', event => {
  if (event.persisted) window.location.reload();
});
tabs.forEach(tab => tab.addEventListener('click', () => setMode(tab.dataset.mode)));
tabs.forEach(tab =>
  tab.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? tabs[0]
        : event.key === 'End'
          ? tabs[1]
          : tabs.find(item => item !== tab);
    setMode(next.dataset.mode);
    next.focus();
  })
);
document.querySelector('#show-password').addEventListener('click', event => {
  const input = document.querySelector('#password');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  event.currentTarget.setAttribute(
    'aria-label',
    show ? 'Hide password' : 'Show password'
  );
  event.currentTarget.title = show ? 'Hide password' : 'Show password';
  event.currentTarget.setAttribute('aria-pressed', String(show));
});

async function openAccount(user) {
  const owner = await billing.isOwner(user.uid).catch(() => false);
  window.location.replace(owner ? './owner.html' : './workspace.html');
}

function busy(value) {
  form.setAttribute('aria-busy', String(value));
  form.querySelectorAll('button').forEach(button => {
    button.disabled = value;
  });
  tabs.forEach(tab => {
    tab.disabled = value;
  });
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  submitting = true;
  busy(true);
  showMessage(message, '');
  try {
    const email = validateEmail(form.elements.email.value);
    const password = form.elements.password.value;
    if (mode === 'register') {
      const name = validateName(form.elements.name.value);
      validatePassword(password, form.elements.confirmation.value);
      await register(name, email, password);
      window.location.replace('./workspace.html');
    } else {
      const { user } = await login(email, password);
      await openAccount(user);
    }
  } catch (error) {
    showMessage(message, friendlyError(error));
    submitting = false;
    busy(false);
  }
});

document.querySelector('#forgot-password').addEventListener('click', async () => {
  busy(true);
  try {
    const email = validateEmail(form.elements.email.value);
    await resetPassword(email);
    showMessage(
      message,
      'If an account uses that address, a password reset email will arrive shortly. Check your spam folder too.',
      'success'
    );
  } catch (error) {
    showMessage(message, friendlyError(error));
  } finally {
    busy(false);
  }
});

const requestedMode = new URLSearchParams(window.location.search).get('mode');
setMode(requestedMode === 'register' ? 'register' : 'login');
observeUser(
  user => {
    if (user && !submitting) openAccount(user);
  },
  error => showMessage(message, friendlyError(error))
).catch(error => showMessage(message, friendlyError(error)));
