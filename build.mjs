import { readFile, writeFile } from 'node:fs/promises';

const open = name => readFile(new URL('src/' + name, import.meta.url), 'utf8');
const [template, css, core, ui] = await Promise.all(['shell.html', 'style.css', 'audio.mjs', 'app.mjs'].map(open));
const logic = core.replace(/^export (?=(?:const|function) )/gm, '');
const controls = ui.replace(/^import .* from '\.\/audio\.mjs';\n/, '');
if (!template.includes('<!-- CSS -->') || !template.includes('<!-- JS -->') ||
    /<\/(?:script|style)/i.test(css + logic + controls)) throw new Error('Template build tidak valid.');
const html = template.replace('<!-- CSS -->', () => '<style>\n' + css + '</style>')
  .replace('<!-- JS -->', () => '<script type="module">\n' + logic + '\n' + controls + '</script>');
await writeFile(new URL('./index.html', import.meta.url), html);
console.log('index.html siap dibuka langsung di browser.');
