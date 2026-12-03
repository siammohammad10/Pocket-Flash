// A plain code editor: a textarea with line numbers. Phones handle a textarea's typing,
// selection and autocorrect-free input better than most code editor libraries.

export class Editor {
  constructor(root, { onChange = () => {} } = {}) {
    this.root = root;
    this.text = root.querySelector('textarea');
    this.gutter = root.querySelector('.gutter');
    this.onChange = onChange;
    this.text.addEventListener('input', () => this.changed());
    this.text.addEventListener('scroll', () => (this.gutter.scrollTop = this.text.scrollTop));
    this.text.addEventListener('keydown', e => this.keydown(e));
    this.renderGutter();
  }

  get value() {
    return this.text.value;
  }

  set value(v) {
    this.text.value = v;
    this.renderGutter();
  }

  changed() {
    this.renderGutter();
    this.onChange(this.text.value);
  }

  renderGutter() {
    const lines = this.text.value.split('\n').length;
    if (lines === this.lines) return;
    this.lines = lines;
    this.gutter.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
  }

  insert(text) {
    // execCommand keeps the browser's undo history working
    if (!document.execCommand('insertText', false, text)) {
      const { selectionStart: s, selectionEnd: e, value } = this.text;
      this.text.value = value.slice(0, s) + text + value.slice(e);
      this.text.selectionStart = this.text.selectionEnd = s + text.length;
    }
    this.changed();
  }

  keydown(e) {
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      this.insert('  ');
    } else if (e.key === 'Enter' && !e.shiftKey) {
      // keep the indentation of the current line, and indent one more level after "{"
      const { selectionStart: s, value } = this.text;
      const lineStart = value.lastIndexOf('\n', s - 1) + 1;
      const line = value.slice(lineStart, s);
      const indent = line.match(/^\s*/)[0] + (/\{\s*$/.test(line) ? '  ' : '');
      e.preventDefault();
      this.insert('\n' + indent);
    }
  }
}
