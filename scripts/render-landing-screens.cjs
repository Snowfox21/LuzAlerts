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
const sources = ['luzicons.jsx', 'luzscreens.jsx', 'luzscreens-a.jsx', 'luzscreens-c.jsx',
  'luzscreens-averia.jsx', 'luzscreens-externa.jsx', 'luzscreens-temporal.jsx'];
// Las averías eligen su foto al azar: en la landing va siempre la primera
// (web/assets/averia-cable-1.jpg), para que el HTML no cambie en cada corrida.
const source = 'Math.random = () => 0;\n' + sources.map((file) => readFileSync(resolve('web', file), 'utf8')).join('\n');
const { code } = transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: [transformJsx],
});
const window = {};
const { ScreenMap } = runInNewContext(
  code + '\n({ ScreenMap })',
  { React, window },
  { filename: 'landing-screens.js' },
);

const previews = {
  'hero-screen-mount': React.createElement(window.TemporalMap),
  'carousel-screen-1': React.createElement(ScreenMap, { showSheet: true }),
  'carousel-screen-2': React.createElement(window.AveriaOnMap),
  'carousel-screen-3': React.createElement(window.TemporalPointCard),
  'carousel-screen-4': React.createElement(window.ExtZoneSheet),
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

