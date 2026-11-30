import { blueprints } from '../import/blueprints.js';
import { downloadStudyPdf } from '../shared/study-pdf.js';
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
const download = document.querySelector('#download-example');
download.addEventListener('click', () => {
  const example = blueprints[select.value];
  downloadStudyPdf(download, message, {
    title: example.title,
    subject: example.label,
    content: [{ text: example.text }],
    filename: 'Blueprint - ' + example.label
  });
});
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
