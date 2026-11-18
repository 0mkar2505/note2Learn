import { blueprints } from '../import/blueprints.js';
import { showMessage } from '../shared/ui.js';
const select = document.querySelector('#blueprint-format');
const message = document.querySelector('#blueprint-message');
function render() {
  const example = blueprints[select.value];
  document.querySelector('#sample-title').textContent = example.title;
  document.querySelector('#sample-kind').textContent = example.label;
  document.querySelector('#sample-content').textContent = example.text;
  showMessage(message, '');
}
select.addEventListener('change', render);
let printFrame;

function printExample() {
  if (printFrame) return;
  const example = blueprints[select.value];
  const button = document.querySelector('#print-example');
  const frame = document.createElement('iframe');
  printFrame = frame;
  button.disabled = true;
  frame.title = 'Printable blueprint';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText =
    'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;';
  frame.srcdoc = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Note2Learn blueprint</title>
  <style>
    :root { color-scheme: light; background: white; color: black; }
    body { margin: 0; font-family: Arial, sans-serif; }
    h1 { font-size: 18pt; margin: 0 0 20px; }
    p { font-size: 9pt; margin: 0 0 12px; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 11pt/1.7 Arial, sans-serif; }
    @page { size: A4; margin: 18mm; }
  </style>
</head>
<body><p></p><h1></h1><pre></pre></body>
</html>`;

  function cleanup() {
    if (printFrame !== frame) return;
    frame.remove();
    printFrame = null;
    button.disabled = false;
    button.focus({ preventScroll: true });
  }

  frame.addEventListener(
    'load',
    () => {
      try {
        const page = frame.contentDocument;
        page.title = example.title;
        page.querySelector('p').textContent = example.label;
        page.querySelector('h1').textContent = example.title;
        page.querySelector('pre').textContent = example.text;
        frame.contentWindow.addEventListener(
          'afterprint',
          () => {
            window.setTimeout(cleanup, 0);
          },
          { once: true }
        );
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch {
        cleanup();
        showMessage(
          message,
          'The print preview could not open. Try again in Chrome or Edge.'
        );
      }
    },
    { once: true }
  );
  document.body.append(frame);
}

document.querySelector('#print-example').addEventListener('click', printExample);
document.querySelector('#copy-example').addEventListener('click', async () => {
  const example = blueprints[select.value];
  try {
    await navigator.clipboard.writeText(`${example.title}\n\n${example.text}`);
    showMessage(
      message,
      'Example copied. Paste it into your document and replace the sample content.',
      'success'
    );
  } catch {
    showMessage(
      message,
      'Clipboard access is unavailable. Select and copy the example text below.'
    );
  }
});
render();
