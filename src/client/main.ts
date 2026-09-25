import './styles/main.css';
import { App } from './app';

const app = new App();
app.start().catch((e) => {
  console.error(e);
  const el = document.getElementById('ui');
  if (el) el.innerHTML = `<div class="modal-back"><div class="modal panel"><h2>Ой! Станция не запустилась</h2><p class="muted">${String(e?.message || e)}</p><p>Нужен браузер с поддержкой WebGL2 (Chrome, Edge, Firefox, Safari 15+).</p></div></div>`;
});
