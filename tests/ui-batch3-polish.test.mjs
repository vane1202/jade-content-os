import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function readStyle(name) {
  return fs.readFileSync(new URL('../src/styles/' + name, import.meta.url), 'utf8');
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('CSS layers keep zero <12px font-size, zero fixed-px line-height, zero hardcoded hexes outside 01-tokens, and zero unguarded :hover', () => {
  const stylesDir = new URL('../src/styles', import.meta.url);
  const files = fs.readdirSync(stylesDir).filter(f => f.endsWith('.css')).sort();

  for (const f of files) {
    const raw = readStyle(f);
    assert.equal(raw.includes('!important'), false, `${f} must not contain !important`);
    const lines = stripCssComments(raw).split(/\r?\n/);
    let depth = 0;
    let inHoverMedia = false;
    let hoverMediaDepth = -1;

    lines.forEach((line, idx) => {
      const ln = idx + 1;
      const fsMatch = line.match(/font-size\s*:\s*([0-9.]+)px/i);
      assert.equal(
        Boolean(fsMatch && parseFloat(fsMatch[1]) < 12),
        false,
        `${f}:${ln} uses <12px font-size: ${line.trim()}`
      );

      assert.equal(
        /line-height\s*:\s*[0-9.]+px/i.test(line),
        false,
        `${f}:${ln} uses fixed-px line-height: ${line.trim()}`
      );

      if (f !== '01-tokens.css') {
        assert.equal(
          /#[0-9a-fA-F]{3,8}\b/.test(line),
          false,
          `${f}:${ln} contains hardcoded hex literal instead of token: ${line.trim()}`
        );
      }

      if (/@media[^{]*hover:\s*hover/.test(line)) {
        inHoverMedia = true;
        hoverMediaDepth = depth;
      }

      assert.equal(
        /:hover\b/.test(line) && !inHoverMedia,
        false,
        `${f}:${ln} defines :hover outside @media (hover: hover): ${line.trim()}`
      );

      for (const ch of line) {
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (inHoverMedia && depth <= hoverMediaDepth) {
            inHoverMedia = false;
            hoverMediaDepth = -1;
          }
        }
      }
    });
  }
});

test('01-tokens and structural stylesheets include Batch 3 tokens, touch polish, mobile 16px input floor, overscroll contain, and thumb fill fix', () => {
  const tokens = readStyle('01-tokens.css');
  for (const tok of [
    '--on-solid',
    '--jade-soft-hover',
    '--jade-dark-hover',
    '--jade-line',
    '--jade-tint',
    '--gold-soft-hover',
    '--line-hover',
    '--story-accent',
    '--paper-warm',
    '--paper-line',
    '--paper-line-soft'
  ]) {
    assert.ok(tokens.includes(tok + ':'), `01-tokens.css missing token ${tok}`);
  }

  const base = readStyle('02-base.css');
  assert.ok(base.includes('-webkit-tap-highlight-color: transparent;'));
  assert.ok(base.includes('touch-action: manipulation;'));

  const layout = readStyle('03-layout.css');
  assert.match(layout, /\.sidebar\s*\{[^}]*overscroll-behavior:\s*contain;/);
  assert.match(layout, /(?:^|\n)\.workbench-menu\[open\] > summary\s*\{/);

  const components = readStyle('04-components.css');
  assert.match(components, /dialog\s*\{[^}]*overscroll-behavior:\s*contain;/);
  assert.match(
    components,
    /@media \(max-width: 820px\), \(pointer: coarse\)[\s\S]*not\(\.editor-title\):not\(\.script-title\):not\(#grok-title\)[\s\S]*font-size:\s*16px;/
  );

  const views = readStyle('05-views.css');
  assert.match(views, /\.script-context\s*\{[^}]*overscroll-behavior:\s*contain;/);
  assert.match(views, /\.script-topic-scroll\s*\{[^}]*overscroll-behavior:\s*contain;/);
  assert.match(views, /\.review-inspector\s*\{[^}]*overscroll-behavior:\s*contain;/);

  const charLab = readStyle('06-character-lab.css');
  assert.match(charLab, /\.char-grid-thumb img\s*\{[^}]*position:\s*absolute;\s*inset:\s*0;/);
  assert.match(charLab, /\.char-grid-thumb \.badge\s*\{[^}]*z-index:\s*1;/);
});
