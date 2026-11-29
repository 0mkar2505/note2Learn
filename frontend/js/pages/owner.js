import { billing, hasProAccess } from '../../../api/billing.js';
import { planLimits, subscriptionTier } from '../../../api/plan-limits.js';
import { openPrivatePage } from '../shared/private-page.js';
import { element, fadeIn, showMessage } from '../shared/ui.js';

const report = document.querySelector('#owner-report');
const month = document.querySelector('#usage-month');
const refresh = document.querySelector('#refresh-report');
const subscriptions = document.querySelector('#subscription-rows');
const usage = document.querySelector('#usage-rows');
const message = document.querySelector('#page-message');
const navigation = document.querySelector('#owner-nav');
const tabs = [...navigation.querySelectorAll('[data-owner-view]')];
const heading = document.querySelector('#owner-heading');
const description = document.querySelector('#owner-description');
const viewDescriptions = {
  overview: 'Account totals and Groq activity for the selected month.',
  users: 'Select an account to see its profile and manage subscription access.',
  usage: 'View Groq PDF cleanup and flashcard usage by month.'
};
const details = document.querySelector('#account-details');
const accountHeading = document.querySelector('#account-heading');
const accountFields = document.querySelector('#account-fields');
const accountActions = document.querySelector('#account-actions');
const profilesUnavailable = document.querySelector('#profiles-unavailable');
const accountCount = document.querySelector('#account-count');
const activeProCount = document.querySelector('#active-pro-count');
const requestCount = document.querySelector('#api-request-count');
const usagePeriod = document.querySelector('#api-period');
const usageTotals = document.querySelector('#usage-totals');
const emptySubscriptions = document.querySelector('#subscriptions-empty');
const emptyUsage = document.querySelector('#usage-empty');
const form = document.querySelector('#subscription-form');
const fields = document.querySelector('#subscription-fields');
const planField = form.elements.plan;
const freeOption = planField.querySelector('[value="free"]');
const paidFields = [form.elements.status, form.elements.accessUntil];
const formMessage = document.querySelector('#subscription-message');
const add = document.querySelector('#add-subscription');
let stop = () => {};
let owner = false;
let generation = 0;
let writing = false;
let editingUid = '';
let accounts = new Map();
let selectedUid = '';

const currentMonth = new Date().toISOString().slice(0, 7);
month.value = currentMonth;

function renderRows(body, rows) {
  body.replaceChildren(
    ...rows.map(values => {
      const row = document.createElement('tr');
      for (const value of values) {
        const cell = document.createElement('td');
        if (value instanceof HTMLElement) cell.append(value);
        else cell.textContent = String(value ?? '—');
        row.append(cell);
      }
      return row;
    })
  );
}

function showView(view) {
  for (const tab of tabs) {
    const selected = tab.dataset.ownerView === view;
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    panel.hidden = !selected;
    tab.classList.toggle('active', selected);
    if (selected) {
      tab.setAttribute('aria-current', 'page');
      heading.textContent = tab.textContent.trim();
      description.textContent = viewDescriptions[view];
    } else {
      tab.removeAttribute('aria-current');
    }
  }
}

function clear() {
  accounts = new Map();
  for (const count of [accountCount, activeProCount, requestCount])
    count.textContent = '';
  usagePeriod.textContent = 'Groq requests';
  usageTotals.textContent = '';
  usageTotals.hidden = true;
  profilesUnavailable.hidden = true;
  renderAccount();
  subscriptions.replaceChildren();
  usage.replaceChildren();
  emptySubscriptions.hidden = true;
  emptyUsage.hidden = true;
}

function updatePlanFields() {
  const free = planField.value === 'free';
  for (const field of paidFields) {
    field.disabled = free;
    field.closest('.field').hidden = free;
  }
}

function showEditor(account) {
  if (!owner || writing) return;
  form.reset();
  const subscription = account?.subscription;
  editingUid = subscription?.uid || '';
  const uid = account?.uid || '';
  form.elements.uid.value = uid;
  form.elements.uid.readOnly = Boolean(uid);
  form.elements.email.value = account?.email || '';
  form.elements.status.value =
    subscription && subscription.status !== 'active' ? 'inactive' : 'active';
  freeOption.hidden = freeOption.disabled = !editingUid;
  planField.value = subscription?.plan ?? 'pro';
  updatePlanFields();
  const date = subscription?.accessUntil?.toDate?.();
  if (date) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    form.elements.accessUntil.value = local.toISOString().slice(0, 16);
  }
  document.querySelector('#subscription-heading').textContent = editingUid
    ? 'Edit subscription'
    : 'Add subscription';
  showMessage(formMessage, '');
  form.hidden = false;
  (uid ? planField : form.elements.uid).focus();
}

function closeEditor() {
  editingUid = '';
  form.reset();
  form.elements.uid.readOnly = false;
  form.hidden = true;
  showMessage(formMessage, '');
}

function renderAccount() {
  const account = accounts.get(selectedUid);
  details.hidden = !account;
  for (const button of subscriptions.querySelectorAll('.account-link')) {
    button.setAttribute('aria-expanded', String(button.dataset.uid === selectedUid));
  }
  accountHeading.textContent = account?.name || 'Account details';
  accountFields.replaceChildren();
  accountActions.replaceChildren();
  if (!account) return;

  const subscription = account.subscription;
  const plan = planLimits[subscriptionTier(subscription)].label;
  const status =
    subscription?.status === 'active' && plan === 'Free'
      ? 'Expired'
      : subscription?.status || 'No subscription';
  const accessUntil = subscription?.accessUntil?.toDate?.()?.toLocaleString() || '—';
  for (const [label, value] of [
    ['Name', account.name || '—'],
    ['Firebase UID', account.uid],
    ['Email', account.email || '—'],
    ['Current plan', plan],
    ['Subscription status', status],
    ['Access until', accessUntil]
  ])
    accountFields.append(
      element(document, 'dt', '', label),
      element(document, 'dd', '', value)
    );

  const edit = element(
    document,
    'button',
    'small-action',
    subscription ? 'Edit subscription' : 'Add subscription'
  );
  edit.type = 'button';
  edit.disabled = writing;
  edit.addEventListener('click', () => showEditor(account));
  accountActions.append(edit);
  if (subscription) {
    const remove = element(
      document,
      'button',
      'small-action danger-text',
      'Remove subscription'
    );
    remove.type = 'button';
    remove.disabled = writing;
    remove.addEventListener('click', () => {
      if (!owner || writing) return;
      if (
        !window.confirm(
          'Remove the subscription for ' +
            (account.name || account.email || account.uid) +
            '?'
        )
      )
        return;
      mutate(() => billing.removeSubscription(account.uid), 'Subscription removed.');
    });
    accountActions.append(remove);
  }
}

function renderAccounts(data) {
  for (const profile of data.profiles || [])
    accounts.set(profile.uid, { ...profile, subscription: null });
  for (const subscription of data.subscriptions) {
    const profile = accounts.get(subscription.uid);
    accounts.set(subscription.uid, {
      uid: subscription.uid,
      name: profile?.name || '',
      email: profile?.email || subscription.email || '',
      subscription
    });
  }

  const sorted = [...accounts.values()].sort((a, b) =>
    (a.name || a.email || a.uid).localeCompare(b.name || b.email || b.uid)
  );
  renderRows(
    subscriptions,
    sorted.map(account => {
      const link = element(
        document,
        'button',
        'small-action account-link',
        account.name || account.email || 'View account'
      );
      link.type = 'button';
      link.dataset.uid = account.uid;
      link.setAttribute('aria-controls', 'account-details');
      link.disabled = writing;
      link.setAttribute(
        'aria-label',
        'View account ' + (account.name || account.email || account.uid)
      );
      link.addEventListener('click', () => {
        selectedUid = account.uid;
        renderAccount();
        accountHeading.focus();
      });
      const tier = subscriptionTier(account.subscription);
      const plan = element(document, 'span', 'owner-plan', planLimits[tier].label);
      plan.dataset.plan = tier;
      return [link, account.uid, plan];
    })
  );
  if (!accounts.has(selectedUid)) selectedUid = '';
  renderAccount();
}

async function load(feedback = '') {
  if (!owner || writing) return;
  const version = ++generation;
  const period = month.value || currentMonth;
  month.value = period;
  refresh.disabled = true;
  clear();
  showMessage(message, 'Loading report…', 'success');
  try {
    const data = await billing.ownerReport(period);
    if (version !== generation) return;
    renderAccounts(data);
    profilesUnavailable.hidden = data.profiles !== null;
    accountCount.textContent = accounts.size.toLocaleString();
    activeProCount.textContent = data.subscriptions
      .filter(row => hasProAccess(row))
      .length.toLocaleString();
    const requests = data.usage.reduce((sum, row) => sum + (row.requests || 0), 0);
    requestCount.textContent = requests.toLocaleString();
    usagePeriod.textContent = 'Groq requests in ' + period;
    const tokens = data.usage.reduce((sum, row) => sum + (row.tokens || 0), 0);
    const hasTokens = data.usage.some(row => Number.isSafeInteger(row.tokens));
    usageTotals.textContent =
      requests.toLocaleString() +
      ' requests' +
      (hasTokens ? ' · ' + tokens.toLocaleString() + ' reported tokens' : '');
    usageTotals.hidden = !data.usage.length;
    renderRows(
      usage,
      data.usage.map(row => [
        accounts.get(row.userId)?.name || accounts.get(row.userId)?.email || row.userId,
        row.operation || 'General',
        row.requests?.toLocaleString(),
        row.tokens?.toLocaleString()
      ])
    );
    emptySubscriptions.hidden = accounts.size > 0;
    emptyUsage.hidden = data.usage.length > 0;
    showMessage(message, feedback, 'success');
  } catch {
    if (version === generation)
      showMessage(
        message,
        feedback
          ? feedback + ' The report could not refresh.'
          : 'Could not load the owner report.'
      );
  } finally {
    if (version === generation) refresh.disabled = writing;
  }
}

function setWriting(value) {
  writing = value;
  fields.disabled = value;
  month.disabled = value;
  refresh.disabled = value;
  add.disabled = value;
  for (const button of subscriptions.querySelectorAll('button')) button.disabled = value;
  for (const button of accountActions.querySelectorAll('button')) button.disabled = value;
}

async function mutate(write, feedback, target = message) {
  if (!owner || writing) return;
  const version = generation;
  setWriting(true);
  showMessage(target, '');
  try {
    await write();
    if (version !== generation) return;
    closeEditor();
  } catch (error) {
    if (version === generation) {
      showMessage(
        target,
        error.code === 'permission-denied'
          ? 'Subscription access was denied. Check owner access and the published Firestore rules.'
          : !error.code && error.message
            ? error.message
            : 'Could not save the subscription change. Try again.'
      );
    }
    return;
  } finally {
    if (version === generation) setWriting(false);
  }
  return load(feedback);
}

function hideReport() {
  owner = false;
  generation++;
  report.hidden = true;
  navigation.hidden = true;
  refresh.hidden = true;
  selectedUid = '';
  showView('overview');
  setWriting(false);
  closeEditor();
  clear();
}

for (const tab of tabs) {
  tab.addEventListener('click', () => {
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    if (!panel.hidden) return;
    showView(tab.dataset.ownerView);
    fadeIn(panel, 500);
  });
}
document.querySelector('#close-account').addEventListener('click', () => {
  const previous = selectedUid;
  selectedUid = '';
  renderAccount();
  const trigger = [...subscriptions.querySelectorAll('button')].find(
    button => button.dataset.uid === previous
  );
  trigger?.focus();
});
refresh.addEventListener('click', () => load());
month.addEventListener('change', () => load());
add.addEventListener('click', () => showEditor());
document.querySelector('#cancel-subscription').addEventListener('click', () => {
  if (writing) return;
  closeEditor();
  add.focus();
});
planField.addEventListener('change', updatePlanFields);
form.addEventListener('submit', event => {
  event.preventDefault();
  if (!owner || writing || !form.reportValidity()) return;
  if (planField.value === 'free') {
    if (
      !editingUid ||
      !window.confirm('Switch this account to Free and end paid access?')
    )
      return;
    const uid = editingUid;
    mutate(
      () => billing.removeSubscription(uid),
      'Account switched to Free.',
      formMessage
    );
    return;
  }
  const values = {
    uid: editingUid || form.elements.uid.value,
    email: form.elements.email.value,
    status: form.elements.status.value,
    plan: form.elements.plan.value,
    accessUntil: form.elements.accessUntil.value
  };
  mutate(
    () => billing.saveSubscription(values, Boolean(editingUid)),
    'Subscription saved.',
    formMessage
  );
});

openPrivatePage(
  user => {
    stop = billing.watchOwner(
      user.uid,
      allowed => {
        if (!allowed) {
          hideReport();
          showMessage(message, 'This account does not have admin access.');
          return;
        }
        if (owner) return;
        owner = true;
        report.hidden = false;
        navigation.hidden = false;
        refresh.hidden = false;
        load();
      },
      () => {
        hideReport();
        showMessage(message, 'Could not verify admin access. Reload to try again.');
      }
    );
  },
  () => {
    stop();
    hideReport();
    showMessage(message, '');
  },
  './admin-login.html'
);
