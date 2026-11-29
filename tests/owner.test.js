import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { hasProAccess } from '../api/billing.js';
import { planLimits, subscriptionTier } from '../api/plan-limits.js';
import { element, fadeIn, showMessage } from '../frontend/js/shared/ui.js';

test('the owner page fetches reports only after authorization and clears them on revocation', async t => {
  const html = await readFile(new URL('../frontend/owner.html', import.meta.url), 'utf8');
  const script = await readFile(
    new URL('../frontend/js/pages/owner.js', import.meta.url),
    'utf8'
  );
  const dom = new JSDOM(html, {
    url: 'https://note2learn.test/owner.html',
    runScripts: 'outside-only'
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const find = id => w.document.getElementById(id);
  let setOwner;
  let respond;
  let loads = 0;
  const writes = [];
  Object.assign(w, {
    hasProAccess,
    planLimits,
    subscriptionTier,
    showMessage,
    element,
    fadeIn,
    confirm: () => true,
    openPrivatePage(ready, _leave, signInPage) {
      assert.equal(signInPage, './admin-login.html');
      ready({ uid: 'test-owner' });
    },
    billing: {
      watchOwner(uid, callback) {
        setOwner = callback;
        return () => {};
      },
      async saveSubscription(values, editing) {
        writes.push(['save', values, editing]);
      },
      async removeSubscription(uid) {
        writes.push(['remove', uid]);
      },
      ownerReport() {
        loads++;
        return new Promise(resolve => {
          respond = resolve;
        });
      }
    }
  });
  w.eval(script.slice(script.indexOf('const report')));
  setOwner(false);
  assert.equal(loads, 0);
  assert.equal(find('owner-report').hidden, true);
  setOwner(true);
  const data = {
    profiles: [
      { uid: 'student', name: 'Asha Sharma', email: 'asha@example.test' },
      { uid: 'free-user', name: 'Free Student', email: 'free@example.test' }
    ],
    subscriptions: [
      {
        uid: 'student',
        email: 'student@example.test',
        plan: 'pro',
        status: 'active',
        accessUntil: {
          toMillis: () => Date.now() + 60000,
          toDate: () => new Date(Date.now() + 60000)
        }
      }
    ],
    usage: [
      {
        userId: 'student',
        service: 'Groq',
        operation: 'PDF cleanup',
        requests: 3,
        tokens: 100
      },
      {
        userId: 'student',
        service: 'Groq',
        operation: 'Flashcard generation',
        requests: 1,
        tokens: 50
      }
    ]
  };
  respond(data);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(find('owner-report').hidden, false);
  assert.equal(find('account-count').textContent, '2');
  assert.equal(find('active-pro-count').textContent, '1');
  assert.equal(find('api-request-count').textContent, '4');
  assert.equal(find('owner-nav').hidden, false);
  const tab = name => w.document.querySelector('[data-owner-view="' + name + '"]');
  const transitions = [];
  find('owner-usage').animate = (_frames, options) => transitions.push(options.duration);
  tab('usage').click();
  tab('usage').click();
  assert.deepEqual(transitions, [500]);
  assert.equal(find('owner-overview').hidden, true);
  assert.equal(find('owner-usage').hidden, false);
  assert.equal(tab('usage').getAttribute('aria-current'), 'page');
  assert.match(find('usage-rows').textContent, /Asha Sharma/);
  assert.match(find('usage-rows').textContent, /PDF cleanup/);
  assert.match(find('usage-rows').textContent, /Flashcard generation/);
  assert.match(find('usage-totals').textContent, /4 requests · 150 reported tokens/);
  tab('users').click();
  assert.equal(find('owner-users').hidden, false);
  assert.equal(find('owner-usage').hidden, true);
  assert.match(find('subscription-rows').textContent, /Free Student/);
  assert.doesNotMatch(find('subscription-rows').textContent, /asha@example.test/);
  find('subscription-rows').querySelector('[data-uid="student"]').click();
  assert.equal(find('account-details').hidden, false);
  assert.match(find('account-fields').textContent, /asha@example.test/);
  assert.match(find('account-fields').textContent, /Current planPro/);
  find('close-account').click();
  const freeUser = find('subscription-rows').querySelector('[data-uid="free-user"]');
  freeUser.click();
  assert.match(find('account-fields').textContent, /No subscription/);
  find('account-actions').querySelector('button').click();
  assert.equal(find('subscription-form').elements.uid.value, 'free-user');
  assert.equal(find('subscription-form').elements.uid.readOnly, true);
  find('cancel-subscription').click();
  find('add-subscription').click();
  const form = find('subscription-form');
  assert.equal(form.hidden, false);
  form.elements.uid.value = 'new-student';
  form.elements.plan.value = 'max';
  form.elements.accessUntil.value = '2099-05-01T12:00';
  const submit = () => form.dispatchEvent(new w.Event('submit', { cancelable: true }));
  submit();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes[0][1].uid, 'new-student');
  assert.equal(writes[0][1].plan, 'max');
  assert.equal(writes[0][2], false);
  respond(data);
  await new Promise(resolve => setImmediate(resolve));

  find('subscription-rows').querySelector('[data-uid="student"]').click();
  find('account-actions').querySelector('button').click();
  assert.equal(form.elements.uid.readOnly, true);
  assert.equal(form.elements.plan.value, 'pro');
  form.elements.plan.value = 'max';
  form.elements.status.value = 'inactive';
  submit();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes[1][1].status, 'inactive');
  assert.equal(writes[1][1].plan, 'max');
  assert.equal(writes[1][2], true);
  respond(data);
  await new Promise(resolve => setImmediate(resolve));

  find('account-actions').querySelector('button').click();
  assert.equal(form.elements.plan.querySelector('[value="free"]').disabled, false);
  form.elements.plan.value = 'free';
  form.elements.plan.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(form.elements.status.disabled, true);
  assert.equal(form.elements.accessUntil.disabled, true);
  form.elements.accessUntil.value = '';
  submit();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes[2], ['remove', 'student']);
  respond({ ...data, subscriptions: [] });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(find('account-fields').textContent, /Current planFree/);
  find('refresh-report').click();
  respond(data);
  await new Promise(resolve => setImmediate(resolve));

  find('account-actions').querySelector('.danger-text').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes[3], ['remove', 'student']);
  setOwner(false);
  respond(data);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(find('owner-report').hidden, true);
  assert.equal(find('subscription-rows').textContent, '');
  assert.equal(find('usage-rows').textContent, '');
  assert.equal(find('account-fields').textContent, '');
  assert.equal(find('owner-nav').hidden, true);
});

test('admin sign-in opens the dashboard only for an enabled owner', async t => {
  const html = await readFile(
    new URL('../frontend/admin-login.html', import.meta.url),
    'utf8'
  );
  const script = await readFile(
    new URL('../frontend/js/pages/admin-login.js', import.meta.url),
    'utf8'
  );
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const { window } = dom;
  const visits = [];
  let notifyAuth;
  const form = window.document.querySelector('#admin-form');
  const mockWindow = {
    addEventListener() {},
    location: { replace: path => visits.push(path) }
  };
  const run = new window.Function(
    'window',
    'billing',
    'observeUser',
    'login',
    'showMessage',
    'friendlyError',
    'validateEmail',
    script.slice(script.indexOf('const form'))
  );
  const billing = {
    async isOwner(uid) {
      return uid === 'owner';
    }
  };
  const login = async email => ({ user: { uid: email.split('@')[0] } });
  run(
    mockWindow,
    billing,
    async callback => {
      notifyAuth = callback;
    },
    login,
    showMessage,
    error => error.message,
    value => value
  );
  const tick = () => new Promise(resolve => setImmediate(resolve));
  notifyAuth({ uid: 'student' });
  await tick();
  assert.match(
    window.document.querySelector('#admin-message').textContent,
    /does not have admin access/
  );
  assert.deepEqual(visits, []);
  for (const email of ['student@example.test', 'owner@example.test']) {
    form.elements.email.value = email;
    form.elements.password.value = 'unused-test-password';
    form.dispatchEvent(new window.Event('submit', { cancelable: true }));
    await tick();
    if (email.startsWith('student')) assert.deepEqual(visits, []);
  }
  assert.deepEqual(visits, ['./owner.html']);
  assert.equal(form.elements.password.value, '');
});
