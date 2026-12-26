import {cp, mkdir, readFile, readdir, stat, writeFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildScopedWorker} from './scoped/build-worker.mjs';

const [output, mode] = process.argv.slice(2);
if (!output || (mode && mode !== '--scoped') || process.argv.length > 4) {
  throw new Error('Usage: node hosted/build-preview.mjs <new output directory> [--scoped]');
}
const target = resolve(output);
const source = fileURLToPath(new URL('../public/', import.meta.url));
await mkdir(target);
await cp(source, target, {recursive:true, errorOnExist:true});
const previewAssets = fileURLToPath(new URL('./preview-assets/', import.meta.url));
for (const file of await readdir(previewAssets)) {
  await cp(join(previewAssets,file), join(target,file), {force:false, errorOnExist:true});
}

function replaceOnce(text, before, after) {
  const index = text.indexOf(before);
  if (index < 0 || text.indexOf(before, index + before.length) >= 0) {
    throw new Error('Expected one preview insertion point: ' + before);
  }
  return text.replace(before, () => after);
}

async function update(file, edit) {
  const path = join(target,file);
  await writeFile(path,edit(await readFile(path,'utf8')));
}

const requestScript = '<script src="/booking-request.js" defer></script>';
const dialog = await readFile(new URL('./booking-form.html', import.meta.url),'utf8');
await update('index.html', original => {
  let html = replaceOnce(original,'</head>',requestScript + '\n<script src="/booking.js" defer></script>\n</head>');
  html = replaceOnce(html,'</body>',dialog + '</body>');
  const unavailable = '<p>Online booking, Band Admin, merchandise, and ticket sales are unavailable.</p>';
  return replaceOnce(html,unavailable,
    '<p id="booking-availability">Online booking, Band Admin, merchandise, and ticket sales are unavailable.</p>\n' +
    '<button type="button" class="btn primary" data-book hidden>Request a booking</button>');
});
const detail = await readFile(new URL('./show-details.html', import.meta.url),'utf8');
await update('shows.html', original => {
  let html = replaceOnce(original,'</head>',requestScript + '\n<script src="/hosted-shows.js" defer></script>\n</head>');
  html = replaceOnce(html,'<div class="events">','<div class="events"><div id="hosted-dates" hidden></div>');
  return replaceOnce(html,'</main>',detail + '</main>');
});
await update('_headers', text => replaceOnce(text,"connect-src 'none'","connect-src 'self'"));
await buildScopedWorker(join(target,'_worker.js'));

async function inspect(dir) {
  let count = 0;
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    const file = join(dir,entry.name);
    if (entry.isDirectory()) count += await inspect(file);
    else {
      if (!entry.isFile() || /\.(?:sql|sqlite3?|env|pem|key|zip)$/i.test(entry.name) ||
          entry.name.startsWith('.')) throw new Error('Unexpected release file: '+file);
      if ((await stat(file)).size > 25*1024*1024) throw new Error('Pages asset exceeds 25 MiB: '+file);
      count++;
    }
  }
  return count;
}
console.log(await inspect(target), 'validated scoped-preview files at', target);
