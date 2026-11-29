import { observeUser } from '../../../api/auth.js';
import { fadeIn } from '../shared/ui.js';

const tabList = document.querySelector('[data-demo-tabs]');
const tabs = [...tabList.querySelectorAll('[role="tab"]')];
const reveal = document.querySelector('#demo-reveal');
const answer = document.querySelector('#demo-answer');

function selectTab(selected) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    if (active && panel.hidden) {
      panel.hidden = false;
      fadeIn(panel, 240);
    } else {
      panel.hidden = !active;
    }
  }
}

for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab));
}

tabList.addEventListener('keydown', event => {
  const index = tabs.indexOf(event.target);
  if (index < 0) return;
  const next = {
    ArrowLeft: (index + tabs.length - 1) % tabs.length,
    ArrowRight: (index + 1) % tabs.length,
    Home: 0,
    End: tabs.length - 1
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  selectTab(tabs[next]);
  tabs[next].focus();
});

tabList.hidden = false;
reveal.addEventListener('click', () => {
  answer.hidden = !answer.hidden;
  reveal.textContent = answer.hidden ? 'Show answer' : 'Hide answer';
  reveal.setAttribute('aria-expanded', String(!answer.hidden));
  if (!answer.hidden) fadeIn(answer, 220);
});

const accountLinks = [...document.querySelectorAll('[data-workspace-link]')].map(
  link => ({
    link,
    href: link.getAttribute('href'),
    label: link.textContent
  })
);

observeUser(user => {
  for (const { link, href, label } of accountLinks) {
    if (user) {
      link.href = './workspace.html';
      link.textContent = 'Open workspace';
    } else {
      link.href = href;
      link.textContent = label;
    }
  }
}).catch(() => {});
