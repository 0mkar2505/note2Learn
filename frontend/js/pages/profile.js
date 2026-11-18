import { ensureProfile, loadProfile, saveProfile } from '../../../api/profile.js';
import { openPrivatePage } from '../shared/private-page.js';
import { validateName } from '../shared/validation.js';
import { friendlyError, showMessage } from '../shared/ui.js';

const form = document.querySelector('#profile-form');
const message = document.querySelector('#profile-message');
let user;
let generation = 0;

function displayName(name) {
  document.querySelector('#profile-display-name').textContent = name;
  document.querySelector('#profile-initial').textContent = name.charAt(0).toUpperCase();
  document.querySelector('#avatar').textContent = name.charAt(0).toUpperCase();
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
    form.querySelector('fieldset').disabled = true;
    form.elements.name.value = user.displayName || 'Student';
    form.elements.email.value = user.email || '';
    document.querySelector('#profile-display-email').textContent = user.email || '';
    displayName(user.displayName || 'Student');
    document.querySelector('#profile-email-status').textContent = user.emailVerified
      ? 'Email verified'
      : 'Email not verified';
    const created = new Date(user.metadata?.creationTime || '');
    document.querySelector('#profile-created').textContent = Number.isFinite(
      created.getTime()
    )
      ? new Intl.DateTimeFormat(undefined, {
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        }).format(created)
      : 'Not available';
    showMessage(message, '');
    connection('Loading profile…', false);
    ensureProfile(user)
      .then(profile => {
        if (generation !== currentGeneration) return;
        form.elements.name.value = profile.name;
        displayName(profile.name);
        connection('Profile connected', true);
      })
      .catch(error => {
        if (generation !== currentGeneration) return;
        connection('Profile needs attention', false);
        showMessage(message, friendlyError(error));
      })
      .finally(() => {
        if (generation === currentGeneration)
          form.querySelector('fieldset').disabled = false;
      });
  },
  () => {
    generation++;
    user = null;
    form.reset();
    document.querySelector('#profile-display-name').textContent = '';
    document.querySelector('#profile-display-email').textContent = '';
    document.querySelector('#profile-created').textContent = '';
    document.querySelector('#profile-email-status').textContent = '';
  }
);

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!user) return;
  const currentGeneration = generation;
  const button = form.querySelector('button[type="submit"]');
  form.querySelector('fieldset').disabled = true;
  button.textContent = 'Saving…';
  try {
    const name = validateName(form.elements.name.value);
    await saveProfile(user, name);
    const profile = await loadProfile(user);
    if (generation !== currentGeneration) return;
    displayName(profile?.name || name);
    connection('Profile connected', true);
    showMessage(message, 'Your profile has been updated.', 'success');
  } catch (error) {
    if (generation === currentGeneration) showMessage(message, friendlyError(error));
  } finally {
    button.textContent = 'Save profile';
    if (generation === currentGeneration) form.querySelector('fieldset').disabled = false;
  }
});
