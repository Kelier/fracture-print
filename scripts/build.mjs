import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {build} from 'esbuild-wasm';

/** 将现有雕刻展台、游戏逻辑和授权声明嵌入可离线运行的 HTML。 */
async function buildGame() {
  const [page, panel, styles, workshopStyles, license, models] = await Promise.all([
    'src/sculpt/page.html', 'src/workshop/panel.html', 'src/sculpt/style.css',
    'src/workshop/style.css', 'src/vendor/LICENSE.txt', 'src/sculpt/models/SOURCES.md'
  ].map(path => readFile(path, 'utf8')));
  const result = await build({entryPoints:['src/sculpt/game.ts'],bundle:true,write:false,format:'iife',target:'es2020',minify:true,legalComments:'none'});
  const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const html = page.replace('<!-- WORKSHOP -->', () => panel)
    .replace('/* INLINE_CSS */', () => styles + '\n' + workshopStyles)
    .replace('/* INLINE_JS */', () => script)
    .replace('</head>', () => '<!--\n' + license + '\n' + models + '\n-->\n</head>');
  await mkdir('site', {recursive:true});
  await writeFile('site/index.html', html);
}
await buildGame();
