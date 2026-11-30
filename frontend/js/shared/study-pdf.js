import { showMessage } from './ui.js';

let loadingPdf;

function loadScript(document, name) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('../../vendor/pdfmake/' + name, import.meta.url);
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error('Could not load the PDF engine.'));
    };
    document.head.append(script);
  });
}

function loadPdfEngine(document) {
  if (!loadingPdf) {
    loadingPdf = loadScript(document, 'pdfmake.min.js')
      .then(() => loadScript(document, 'vfs_fonts.js'))
      .then(() => document.defaultView.pdfMake)
      .catch(error => {
        loadingPdf = null;
        throw error;
      });
  }
  return loadingPdf;
}

export function notePdfBlocks(ops) {
  const blocks = [];
  let spans = [];
  for (const { insert, attributes = {} } of ops) {
    const { bold, italic, underline, size, header, list, blockquote } = attributes;
    const fontSize = { small: 9, large: 15, huge: 21 }[size];
    for (const [index, text] of insert.replaceAll('\u00a0', ' ').split('\n').entries()) {
      if (index) {
        const line = { text: spans.length ? spans : ' ' };
        if (header) line.style = 'heading' + header;
        if (blockquote) line.style = 'quote';
        if (attributes['code-block']) line.style = 'code';
        if (list) {
          const kind = list === 'ordered' ? 'ol' : 'ul';
          const previous = blocks.at(-1);
          if (previous?.[kind]) previous[kind].push(line);
          else blocks.push({ [kind]: [line] });
        } else {
          blocks.push(line);
        }
        spans = [];
      }
      if (text) {
        spans.push({
          text,
          ...(bold && { bold: true }),
          ...(italic && { italics: true }),
          ...(underline && { decoration: 'underline' }),
          ...(fontSize && { fontSize })
        });
      }
    }
  }
  if (spans.length) blocks.push({ text: spans });
  return blocks;
}

export async function downloadStudyPdf(
  button,
  message,
  { title, subject, content, filename = title }
) {
  if (button.disabled) return;
  button.disabled = true;
  showMessage(message, '');
  try {
    const pdf = await loadPdfEngine(button.ownerDocument);
    const safeName = filename
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
    const definition = {
      info: { title },
      pageSize: 'A4',
      pageMargins: [48, 48, 48, 48],
      defaultStyle: {
        fontSize: 11,
        lineHeight: 1.25,
        color: '#171717',
        preserveLeadingSpaces: true
      },
      styles: {
        subject: { fontSize: 9, color: '#525252', margin: [0, 0, 0, 6] },
        title: { fontSize: 22, bold: true, margin: [0, 0, 0, 16] },
        heading1: { fontSize: 18, bold: true, margin: [0, 8, 0, 4] },
        heading2: { fontSize: 15, bold: true, margin: [0, 8, 0, 4] },
        heading3: { fontSize: 13, bold: true, margin: [0, 6, 0, 3] },
        quote: { italics: true, margin: [12, 2, 0, 2] },
        code: { fontSize: 10, background: '#f2f2f2', margin: [8, 0, 0, 0] }
      },
      content: [
        ...(subject ? [{ text: subject, style: 'subject' }] : []),
        { text: title, style: 'title' },
        ...content
      ]
    };
    await pdf
      .createPdf(definition)
      .download(safeName ? 'Note2Learn - ' + safeName + '.pdf' : 'Note2Learn.pdf');
  } catch {
    showMessage(message, 'Could not download the PDF. Try again.');
  } finally {
    button.disabled = false;
  }
}
