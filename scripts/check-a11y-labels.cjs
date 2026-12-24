#!/usr/bin/env node
/**
 * Fails when an IconButton in the Flutter code has neither a `tooltip:` nor a surrounding `Semantics(`.
 * Icon-only controls are unusable with a screen reader (TalkBack) without a label.
 *
 *   node scripts/check-a11y-labels.cjs
 */
const fs = require('fs');
const path = require('path');

const roots = ['apps/mobile/lib', 'packages/grs_ui/lib', 'packages/grs_core/lib'].map((r) => path.join(__dirname, '..', r));

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith('.dart')) yield p;
  }
}

let total = 0;
const missing = [];
for (const root of roots) {
  for (const file of walk(root)) {
    const src = fs.readFileSync(file, 'utf8');
    const re = /\bIconButton(?:\.\w+)?\(/g;
    let m;
    while ((m = re.exec(src))) {
      let i = re.lastIndex;
      let depth = 1;
      while (depth && i < src.length) {
        if (src[i] === '(') depth++;
        else if (src[i] === ')') depth--;
        i++;
      }
      const block = src.slice(m.index, i);
      // look a little before the widget for a wrapping Semantics(
      const before = src.slice(Math.max(0, m.index - 120), m.index);
      total++;
      if (!/tooltip\s*:/.test(block) && !/Semantics\(/.test(block) && !/Semantics\(/.test(before)) {
        missing.push(`${path.relative(path.join(__dirname, '..'), file)}:${src.slice(0, m.index).split('\n').length}`);
      }
    }
  }
}
console.log(`IconButtons checked: ${total}; without a tooltip/Semantics label: ${missing.length}`);
if (missing.length) {
  for (const m of missing) console.error(`  missing label: ${m}`);
  process.exit(1);
}
