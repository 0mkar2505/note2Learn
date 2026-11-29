const maxBytes = 15 * 1024 * 1024;
const maxPages = 100;
const maxText = 250000;

export function pageText(items) {
  let text = '';
  let previous;
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    if (previous && !/\s$/.test(text) && !/^\s/.test(item.str) && item.str) {
      const movedDown =
        Math.abs(previous.transform[5] - item.transform[5]) >
        Math.max(2, Math.min(previous.height, item.height) * 0.55);
      const gap = item.transform[4] - previous.transform[4] - previous.width;
      if (movedDown) text += '\n';
      else if (gap > Math.max(1, item.height * 0.15)) text += ' ';
    }
    text += item.str;
    if (item.hasEOL) text += '\n';
    previous = item;
  }
  return text.trim();
}

export async function extractPdf(file, progress) {
  if (!file || !/\.pdf$/i.test(file.name) || !file.size || file.size > maxBytes)
    throw new Error('Choose a PDF under 15 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-'))
    throw new Error('The selected file is not a PDF.');

  const base = new URL('../../vendor/pdfjs/', import.meta.url);
  let pdfjs;
  try {
    pdfjs = await import(new URL('pdf.mjs', base).href);
  } catch {
    throw new Error('Could not load the PDF reader. Refresh and try again.');
  }
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', base).href;
  const task = pdfjs.getDocument({
    data: bytes,
    cMapUrl: new URL('cmaps/', base).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', base).href,
    enableXfa: false,
    useWasm: false
  });
  let pdf;
  try {
    pdf = await task.promise;
  } catch (error) {
    await task.destroy().catch(() => {});
    if (error.name === 'PasswordException')
      throw new Error('Unlock the password-protected PDF and try again.');
    throw new Error('Could not read this PDF. Try opening and saving it again.');
  }
  try {
    if (pdf.numPages > maxPages) throw new Error('Use a PDF with 100 pages or fewer.');
    const pages = [];
    const emptyPages = [];
    let size = 0;
    for (let number = 1; number <= pdf.numPages; number++) {
      progress(number, pdf.numPages);
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const text = pageText(content.items);
      page.cleanup();
      if (text) pages.push(text);
      else emptyPages.push(number);
      size += text.length;
      if (size > maxText)
        throw new Error('This PDF contains too much text. Split it into smaller files.');
    }
    if (!pages.length)
      throw new Error('No selectable text was found. Scanned PDFs need OCR first.');
    return { text: pages.join('\n\n'), emptyPages };
  } finally {
    await task.destroy();
  }
}
