let activeFrame;

export function openPrintFrame(button, source, fill, onError) {
  if (activeFrame) return;
  const document = button.ownerDocument;
  const view = document.defaultView;
  const frame = document.createElement('iframe');
  activeFrame = frame;
  button.disabled = true;
  frame.title = 'Printable study material';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText =
    'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;';
  frame.srcdoc = source;

  function cleanup() {
    if (activeFrame !== frame) return;
    view.removeEventListener('pagehide', cleanup);
    frame.remove();
    activeFrame = null;
    button.disabled = false;
    button.focus({ preventScroll: true });
  }

  view.addEventListener('pagehide', cleanup, { once: true });
  frame.addEventListener(
    'load',
    () => {
      try {
        fill(frame.contentDocument);
        frame.contentWindow.addEventListener(
          'afterprint',
          () => view.setTimeout(cleanup, 0),
          { once: true }
        );
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch {
        cleanup();
        onError();
      }
    },
    { once: true }
  );
  document.body.append(frame);
}
