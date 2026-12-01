function setTone(tone) {
  document.body.dataset.tone = tone;
  document.querySelectorAll('[data-tone-set]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.toneSet === tone));
  });
}

function toggleGroup(btn) {
  const open = btn.getAttribute('aria-expanded') === 'true';
  btn.setAttribute('aria-expanded', String(!open));
  const body = document.querySelector(`#${btn.dataset.body}`);
  if (body) body.hidden = open;
}

document.querySelectorAll('[data-tone-set]').forEach((b) => {
  b.addEventListener('click', () => setTone(b.dataset.toneSet));
});
document.querySelectorAll('[data-toggle]').forEach((b) => {
  b.addEventListener('click', () => toggleGroup(b));
});
document.querySelectorAll('[data-open]').forEach((b) => {
  b.addEventListener('click', () => {
    const body = document.querySelector(`#${b.dataset.body}`);
    if (body) body.hidden = !body.hidden;
  });
});
