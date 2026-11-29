import { observeUser, logout } from '../../../api/auth.js';
import { loadProfile } from '../../../api/profile.js';
import { friendlyError, showMessage } from './ui.js';

export function openPrivatePage(
  onReady,
  onLeave = () => {},
  signInPage = './login.html'
) {
  const workspace = document.querySelector('#workspace');
  const boot = document.querySelector('#boot');
  let currentUser = null;
  let version = 0;
  let leaving = false;
  let signingOut = false;
  let stopAuth = () => {};

  function hide() {
    workspace.hidden = true;
    boot.hidden = false;
    version++;
    onLeave();
  }

  function fail(error) {
    hide();
    document.querySelector('#boot-title').textContent = 'Unable to open your workspace';
    showMessage(document.querySelector('#boot-message'), friendlyError(error));
  }

  function showUser(user) {
    if (leaving) return;
    hide();
    if (!user) {
      window.location.replace(signInPage);
      return;
    }
    const currentVersion = version;
    boot.hidden = true;
    workspace.hidden = false;
    const avatar = document.querySelector('#avatar');
    avatar.textContent = (user.displayName || 'Student').charAt(0).toUpperCase();
    loadProfile(user)
      .then(profile => {
        if (profile && version === currentVersion && !leaving) {
          avatar.textContent = profile.name.charAt(0).toUpperCase();
        }
      })
      .catch(() => {});
    Promise.resolve()
      .then(() => {
        if (version === currentVersion && !leaving) return onReady(user);
      })
      .catch(error => {
        if (version === currentVersion && !leaving) fail(error);
      });
  }

  window.addEventListener('pagehide', () => {
    leaving = true;
    hide();
    stopAuth();
  });

  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      hide();
      window.location.reload();
    }
  });

  observeUser(user => {
    currentUser = user;
    if (!signingOut || !user) showUser(user);
  }, fail)
    .then(unsubscribe => {
      stopAuth = unsubscribe;
      if (leaving) stopAuth();
    })
    .catch(fail);

  document.querySelector('#sign-out').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    signingOut = true;
    hide();
    try {
      await logout();
      window.location.replace(signInPage);
    } catch (error) {
      signingOut = false;
      showUser(currentUser);
      const target =
        document.querySelector('#page-message') ||
        document.querySelector('#boot-message');
      Promise.resolve().then(() => showMessage(target, friendlyError(error)));
      button.disabled = false;
    }
  });
}
