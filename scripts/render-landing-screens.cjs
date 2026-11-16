// Regenerate the static landing previews after editing their JSX sources.
// Run from the repository root with the mobile dependencies installed:
// node scripts/render-landing-screens.cjs
const { readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createRequire } = require('node:module');
const { runInNewContext } = require('node:vm');

const fromMobile = createRequire(resolve('mobile/package.json'));
const React = fromMobile('react');
const { renderToStaticMarkup } = fromMobile('react-dom/server');
const { transformSync } = fromMobile('@babel/core');
const transformJsx = fromMobile('@babel/plugin-transform-react-jsx');
const sources = ['luzicons.jsx', 'luzscreens.jsx', 'luzscreens-a.jsx', 'luzscreens-c.jsx'];
const source = sources.map((file) => readFileSync(resolve('web', file), 'utf8')).join('\n');
const { code } = transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: [transformJsx],
});
const { ScreenMap, ScreenList, ScreenDetail } = runInNewContext(
  code + '\n({ ScreenMap, ScreenList, ScreenDetail })',
  { React, window: {} },
  { filename: 'landing-screens.js' },
);

const previews = {
  'hero-screen-mount': React.createElement(ScreenMap, { showSheet: true }),
  'carousel-screen-1': React.createElement(ScreenMap),
  'carousel-screen-2': React.createElement(ScreenList),
  'carousel-screen-3': React.createElement(ScreenDetail),
};

const filename = process.argv[2] || 'web/index.html';
let html = readFileSync(filename, 'utf8');
for (const [id, screen] of Object.entries(previews)) {
  const block = new RegExp(`(<!-- preview:${id} -->)[\\s\\S]*?(<!-- /preview:${id} -->)`);
  if (!block.test(html)) throw new Error(`Missing preview markers for ${id}`);
  const markup = renderToStaticMarkup(screen);
  html = html.replace(block, (_, start, end) => `${start}\n${markup}\n${end}`);
}
writeFileSync(filename, html);

