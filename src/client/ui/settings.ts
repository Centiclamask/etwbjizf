import type { App } from '../app';
import type { Quality } from '../engine/renderer';
import { saveProfile } from '../meta/profile';
import { h } from './dom';
import { openModal } from './modal';

export function openSettings(app: App): void {
  const m = openModal('⚙️ Настройки');
  const s = app.profile.settings;
  const apply = () => {
    saveProfile(app.profile);
    app.applySettings();
  };
  const slider = (label: string, key: 'master' | 'music' | 'sfx' | 'voice' | 'sens', min = 0, max = 1, step = 0.05) => {
    const val = h('span', { class: 'muted' }, `${Math.round((s[key] as number) * 100)}%`);
    const inp = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(s[key]) }) as HTMLInputElement;
    inp.addEventListener('input', () => {
      (s[key] as number) = Number(inp.value);
      val.textContent = `${Math.round(Number(inp.value) * 100)}%`;
      apply();
    });
    return h('label', { class: 'row', style: { justifyContent: 'space-between', margin: '8px 0' } }, h('span', { style: { width: '200px' } }, label), inp, val);
  };
  const toggle = (label: string, key: 'invertY' | 'shake' | 'subtitles' | 'fps') => {
    const inp = h('input', { type: 'checkbox', checked: !!s[key] }) as HTMLInputElement;
    inp.addEventListener('change', () => {
      (s[key] as boolean) = inp.checked;
      apply();
    });
    return h('label', { class: 'row', style: { margin: '8px 0', gap: '12px' } }, inp, label);
  };
  const names: Record<Quality, string> = { low: 'Низкое (слабые ПК)', medium: 'Среднее', high: 'Высокое (тени, MSAA)' };
  const quality = h('select', { class: 'field', style: { width: '220px' } }, ...(['low', 'medium', 'high'] as Quality[]).map((q) => h('option', { value: q, selected: s.quality === q }, names[q]))) as HTMLSelectElement;
  quality.addEventListener('change', () => {
    s.quality = quality.value as Quality;
    apply();
  });
  const fov = h('input', { type: 'range', min: '55', max: '100', step: '1', value: String(s.fov) }) as HTMLInputElement;
  const fovVal = h('span', { class: 'muted' }, `${s.fov}°`);
  fov.addEventListener('input', () => {
    s.fov = Number(fov.value);
    fovVal.textContent = `${s.fov}°`;
    apply();
  });
  m.body.append(
    h('div', { class: 'title', style: { color: 'var(--cyan)' } }, '🔊 Звук'),
    slider('Общая громкость', 'master'),
    slider('Музыка', 'music'),
    slider('Эффекты', 'sfx'),
    slider('Голос ведущего', 'voice'),
    toggle('Субтитры ведущего', 'subtitles'),
    h('div', { class: 'title', style: { color: 'var(--cyan)', marginTop: '14px' } }, '🖥️ Графика'),
    h('label', { class: 'row', style: { justifyContent: 'space-between', margin: '8px 0' } }, h('span', null, 'Качество'), quality),
    h('label', { class: 'row', style: { justifyContent: 'space-between', margin: '8px 0' } }, h('span', { style: { width: '200px' } }, 'Поле зрения (FOV)'), fov, fovVal),
    toggle('Тряска камеры', 'shake'),
    toggle('Показывать FPS и пинг', 'fps'),
    h('div', { class: 'title', style: { color: 'var(--cyan)', marginTop: '14px' } }, '🖱️ Управление'),
    slider('Чувствительность мыши', 'sens', 0.2, 3, 0.05),
    toggle('Инвертировать ось Y', 'invertY'),
  );
}
