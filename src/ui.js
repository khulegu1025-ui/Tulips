// The thin layer of words and buttons over the scene.
const $ = (id) => document.getElementById(id);

export class UI {
  constructor(cfg, { coarse }) {
    this.cfg = cfg;
    this.root = $('ui');
    this.loaderFill = $('loader-fill');
    this.loader = $('loader');
    this.start = $('start');
    this.introText = $('intro-text');
    this.hint = $('hint');
    this.locked = $('locked');
    this.progress = $('progress');
    this.ending = $('ending');
    this.sound = $('sound');
    this.gyro = $('gyro');
    this.announcer = $('announce');

    $('start-label').textContent = cfg.start;
    $('intro-eyebrow').textContent = cfg.intro.eyebrow;
    const introTitle = $('intro-title');
    const introEm = document.createElement('em');
    introEm.textContent = cfg.intro.em;
    introTitle.append(cfg.intro.line, document.createElement('br'), introEm);
    $('hint-label').textContent = coarse ? cfg.hint.touch : cfg.hint.mouse;
    this.locked.textContent = cfg.locked;
    $('ending-eyebrow').textContent = cfg.ending.eyebrow;
    // The closing words appear one after another.
    const title = $('ending-title');
    let n = 0;
    const addWords = (text, parent) =>
      text.split(' ').forEach((w) => {
        const s = document.createElement('span');
        s.className = 'word';
        s.style.setProperty('--i', n++);
        s.textContent = w;
        parent.append(s, ' ');
      });
    addWords(cfg.ending.line, title);
    title.append(document.createElement('br'));
    const endEm = document.createElement('em');
    addWords(cfg.ending.em, endEm);
    title.append(endEm);
    $('ending-note').textContent = cfg.ending.note;
    $('replay-label').textContent = cfg.ending.replay;

    const icon =
      '<svg viewBox="0 0 24 30" aria-hidden="true"><path d="M12 28V14" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round"/><path d="M5 3L8.5 6L12 2L15.5 6L19 3V10C19 15 5 15 5 10Z" fill="currentColor"/></svg>';
    this.dots = [0, 1, 2, 3, 4, 5].map((i) => {
      const d = document.createElement('span');
      d.className = i === 0 ? 'dot dot-tulip' : 'dot';
      if (i === 0) d.innerHTML = icon;
      this.progress.appendChild(d);
      return d;
    });
  }

  setLoading(p) {
    this.loaderFill.style.transform = `scaleX(${p})`;
  }

  hideLoader() {
    this.loader.classList.add('is-gone');
  }

  showStart(onStart) {
    this.start.hidden = false;
    requestAnimationFrame(() => this.start.classList.add('is-shown'));
    this.start.onclick = onStart;
  }

  hideStart() {
    this.start.classList.remove('is-shown');
    this.start.classList.add('is-gone');
    setTimeout(() => {
      this.start.hidden = true;
      this.start.classList.remove('is-gone');
    }, 1200);
  }

  showIntroText() {
    this.introText.classList.add('is-shown');
  }

  hideIntroText() {
    this.introText.classList.remove('is-shown');
  }

  showHint() {
    this.hint.classList.add('is-shown');
  }

  hideHint() {
    this.hint.classList.remove('is-shown');
  }

  setLocked(on) {
    this.locked.classList.toggle('is-shown', on);
  }

  showProgress() {
    this.progress.classList.add('is-shown');
  }

  setProgress(found, here) {
    this.dots.forEach((d, i) => {
      d.classList.toggle('is-found', i === 0 || i <= found);
      d.classList.toggle('is-here', i === here);
    });
    this.progress.setAttribute('aria-label', `${found} of 5 memories found`);
  }

  showEnding() {
    this.ending.classList.add('is-shown');
    this.ending.setAttribute('aria-hidden', 'false');
  }

  setEndingNear(near) {
    this.ending.classList.toggle('is-away', !near);
  }

  hideEnding() {
    this.ending.classList.remove('is-shown', 'is-away');
    this.ending.setAttribute('aria-hidden', 'true');
  }

  setSound(on) {
    this.sound.setAttribute('aria-pressed', String(on));
    this.sound.setAttribute('aria-label', on ? 'Turn soft music off' : 'Turn soft music on');
    $('sound-label').textContent = on ? 'Sound on' : 'Sound off';
  }

  showGyro() {
    this.gyro.hidden = false;
  }

  setGyro(on) {
    this.gyro.setAttribute('aria-pressed', String(on));
    $('gyro-label').textContent = on ? 'Tilt on' : 'Tilt to look';
  }

  announce(text) {
    this.announcer.textContent = text;
  }

  resetForReplay() {
    this.hideIntroText();
    this.hideHint();
    this.setLocked(false);
    this.hideEnding();
    this.progress.classList.remove('is-shown');
    this.setProgress(0, 0);
  }
}
