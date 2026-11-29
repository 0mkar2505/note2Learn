import { ensureProfile, loadProfile, saveProfile } from '../../../api/profile.js';
import { openPrivatePage } from '../shared/private-page.js';
import { validateName } from '../shared/validation.js';
import { friendlyError, showMessage } from '../shared/ui.js';

const form = document.querySelector('#profile-form');
const message = document.querySelector('#profile-message');
const fields = form.querySelector('fieldset');
const save = form.querySelector('button[type="submit"]');
const updated = document.querySelector('#profile-updated');
let user;
let generation = 0;

function displayName(name) {
  document.querySelector('#profile-display-name').textContent = name;
  document.querySelector('#profile-initial').textContent = name.charAt(0).toUpperCase();
  document.querySelector('#avatar').textContent = name.charAt(0).toUpperCase();
}

function dateLabel(date) {
  if (!date || !Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  }).format(date);
}

function showProfile(name, updatedAt) {
  const input = form.elements.name;
  input.value = name;
  input.defaultValue = name;
  displayName(name);
  const date = dateLabel(updatedAt?.toDate?.());
  updated.textContent = date ? 'Last updated ' + date : '';
  updated.hidden = !date;
}

function connection(text, connected) {
  const status = document.querySelector('#profile-status');
  status.textContent = text;
  status.dataset.connected = String(connected);
}

openPrivatePage(
  current => {
    user = current;
    const currentGeneration = ++generation;
    fields.disabled = true;
    showProfile(user.displayName || 'Student');
    form.elements.email.value = user.email || '';
    form.elements.email.defaultValue = form.elements.email.value;
    document.querySelector('#profile-display-email').textContent = user.email || '';
    document.querySelector('#profile-email-status').textContent = user.emailVerified
      ? 'Email verified'
      : 'Email not verified';
    const created = new Date(user.metadata?.creationTime || '');
    document.querySelector('#profile-created').textContent =
      dateLabel(created) || 'Not available';
    showMessage(message, '');
    connection('Loading profile…', false);
    ensureProfile(user)
      .then(profile => {
        if (generation !== currentGeneration) return;
        showProfile(profile.name, profile.updatedAt);
        connection('Profile connected', true);
      })
      .catch(error => {
        if (generation !== currentGeneration) return;
        connection('Profile needs attention', false);
        showMessage(message, friendlyError(error));
      })
      .finally(() => {
        if (generation === currentGeneration) fields.disabled = false;
      });
  },
  () => {
    generation++;
    user = null;
    showProfile('');
    form.elements.email.value = '';
    form.elements.email.defaultValue = '';
    fields.disabled = true;
    save.textContent = 'Save changes';
    connection('Loading profile…', false);
    showMessage(message, '');
    document.querySelector('#profile-display-email').textContent = '';
    document.querySelector('#profile-created').textContent = '';
    document.querySelector('#profile-email-status').textContent = '';
  }
);

form.addEventListener('reset', () => showMessage(message, ''));

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!user || fields.disabled) return;
  const currentGeneration = generation;
  fields.disabled = true;
  save.textContent = 'Saving…';
  try {
    const name = validateName(form.elements.name.value);
    await saveProfile(user, name);
    const profile = await loadProfile(user);
    if (generation !== currentGeneration) return;
    showProfile(profile?.name || name, profile?.updatedAt);
    connection('Profile connected', true);
    showMessage(message, 'Your profile has been updated.', 'success');
  } catch (error) {
    if (generation === currentGeneration) showMessage(message, friendlyError(error));
  } finally {
    if (generation === currentGeneration) {
      save.textContent = 'Save changes';
      fields.disabled = false;
    }
  }
});
