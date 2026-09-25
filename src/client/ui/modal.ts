import { h } from './dom';

export interface ModalHandle {
  el: HTMLElement;
  body: HTMLElement;
  close(): void;
}

let openCount = 0;
export const modalCount = () => openCount;

/** Centered modal (side: 'right' → docked side panel so the 3D scene stays visible). */
export function openModal(title: string, opts: { side?: 'right'; wide?: boolean; onClose?: () => void } = {}): ModalHandle {
  const body = h('div');
  const box = h('div', { class: 'modal panel', style: opts.side ? { width: 'min(520px, 96vw)', maxHeight: '92vh', marginLeft: 'auto', marginRight: '2vw' } : opts.wide ? { width: 'min(1100px, 96vw)' } : undefined }, h('h2', null, title), body);
  const back = h('div', { class: 'modal-back', style: opts.side ? { background: 'rgba(5,2,15,.25)' } : undefined }, box);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    openCount--;
    back.remove();
    window.removeEventListener('keydown', onKey, true);
    opts.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      close();
    }
  };
  window.addEventListener('keydown', onKey, true);
  box.appendChild(h('button', { class: 'btn small ghost close', onclick: close }, '✕'));
  back.addEventListener('mousedown', (e) => {
    if (e.target === back) close();
  });
  openCount++;
  document.getElementById('ui')!.appendChild(back);
  return { el: box, body, close };
}
