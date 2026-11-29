import { billing } from '../../../api/billing.js';
import { planLimits } from '../../../api/plan-limits.js';
import { openPrivatePage } from '../shared/private-page.js';
import { showMessage } from '../shared/ui.js';

const status = document.querySelector('#plan-status');
const message = document.querySelector('#page-message');
const cards = document.querySelectorAll('.plan-card');
let stop = () => {};

for (const card of cards) {
  const limits = planLimits[card.dataset.tier];
  for (const number of card.querySelectorAll('[data-limit]')) {
    number.textContent = limits[number.dataset.limit].toLocaleString();
  }
}

function showCurrentPlan(tier) {
  for (const card of cards) {
    const current = card.dataset.tier === tier;
    card.toggleAttribute('data-current', current);
    card.querySelector('.plan-badge').hidden = !current;
  }
}

openPrivatePage(
  user => {
    stop = billing.watchSubscription(
      user.uid,
      (subscription, paid, tier) => {
        showMessage(message, '');
        showCurrentPlan(tier);
        const label = planLimits[tier].label;
        const end = paid ? subscription.accessUntil.toDate().toLocaleDateString() : '';
        status.textContent = end
          ? 'Current plan: ' + label + ' · Access until ' + end
          : 'Current plan: ' + label;
      },
      () => {
        showCurrentPlan();
        status.textContent = 'Plan unavailable';
        showMessage(message, 'Could not check your plan. Reload to try again.');
      }
    );
  },
  () => {
    stop();
    showCurrentPlan();
    status.textContent = 'Checking your plan…';
    showMessage(message, '');
  }
);
