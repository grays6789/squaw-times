// Builds the kttimes.app website into _site/.
// The privacy and support pages are generated from PRIVACY.md and SUPPORT.md
// at the repository root, so those files stay the single source of truth.
//
//   node site/build.mjs            # writes _site/
//   node site/build.mjs --out dir  # writes somewhere else

import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Paste the App Store link here once Apple approves the listing,
// e.g. 'https://apps.apple.com/us/app/kt-times/id1234567890'.
// While it is empty the site shows "Coming soon to the App Store".
export const APP_STORE_URL = 'https://apps.apple.com/us/app/kt-times-tahoe-lift-lines/id6850002835';

export const DOMAIN = 'kttimes.app';
export const SUPPORT_EMAIL = 'Grayson@tigertail.design';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

// ---------- Minimal Markdown for PRIVACY.md and SUPPORT.md ----------

const esc = s => s.replace(/&(?!(?:[a-z]+|#\d+);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Links between the Markdown documents point at the site pages instead.
const pageFor = { 'PRIVACY.md': '/privacy/', 'SUPPORT.md': '/support/', 'README.md': '/' };

function inline(text) {
  // Keep entities the source already wrote, such as &lt;5 min.
  let out = text.replace(/&lt;/g, '\u0001').replace(/&gt;/g, '\u0002');
  out = esc(out).replace(/\u0001/g, '&lt;').replace(/\u0002/g, '&gt;');
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const target = pageFor[href] ?? href;
    const external = /^https?:/.test(target) && !target.includes(DOMAIN);
    return `<a href="${target}"${external ? ' rel="noopener"' : ''}>${label}</a>`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  return out;
}

const cells = row => row.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

export function markdown(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) { html.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (line.startsWith('|') && /^\|?\s*-{3}/.test(lines[i + 1] ?? '')) {
      const head = cells(line);
      i += 2;
      const body = [];
      while (i < lines.length && lines[i].startsWith('|')) body.push(cells(lines[i++]));
      html.push('<div class="table"><table><thead><tr>' + head.map(c => `<th scope="col">${inline(c)}</th>`).join('') +
        '</tr></thead><tbody>' + body.map(r => '<tr>' + r.map(c => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') +
        '</tbody></table></div>');
      continue;
    }
    if (/^[-*]\s/.test(line)) {
      const items = [];
      while (i < lines.length && /^[-*]\s/.test(lines[i])) items.push(lines[i++].replace(/^[-*]\s+/, ''));
      html.push('<ul>' + items.map(t => `<li>${inline(t)}</li>`).join('') + '</ul>');
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#|\||[-*]\s)/.test(lines[i])) para.push(lines[i++]);
    html.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return html.join('\n');
}

// ---------- Page shell ----------

const nav = current => [
  ['/', 'Home', 'hide-s'],
  ['/lifts/', 'Lifts', ''],
  ['/support/', 'Support', ''],
  ['/privacy/', 'Privacy', ''],
].map(([href, label, cls]) =>
  `<a href="${href}"${cls ? ` class="${cls}"` : ''}${href === current ? ' aria-current="page"' : ''}>${label}</a>`).join('');

function page({ path, title, description, body }) {
  const url = `https://${DOMAIN}${path}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#0e2b3c">
${APP_STORE_URL ? `<meta name="apple-itunes-app" content="app-id=${APP_STORE_URL.match(/id(\d+)/)[1]}">` : ''}
<meta property="og:type" content="website">
<meta property="og:site_name" content="KT Times">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="https://${DOMAIN}/assets/social.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/logo.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/bold.woff" as="font" type="font/woff" crossorigin>
<link rel="stylesheet" href="/assets/style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
<a class="brand" href="/"><img src="/assets/logo.svg" alt="" width="34" height="34">KT Times</a>
<nav aria-label="Site">${nav(path)}</nav>
</div></header>
<main id="main">
${body}
</main>
<footer class="foot"><div class="wrap">
<p>KT Times is an independent app. It is not affiliated with or endorsed by Palisades Tahoe, Alterra or Ikon Pass. Always check official reports, signs and ski patrol.</p>
<nav aria-label="Footer"><a href="/support/">Support</a><a href="/privacy/">Privacy policy</a><a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></nav>
</div></footer>
${path === '/' ? `<script>
// People who ask their device for less motion get the still image, with the video a tap away.
(function () {
  var v = document.querySelector('.show video');
  if (!v) return;
  // Keep the opening frame clear, with sound and playback controls on interaction.
  function enableControls() { v.controls = true; }
  v.addEventListener('pointerenter', enableControls, {once:true});
  v.addEventListener('focus', enableControls, {once:true});
  if (!window.matchMedia || !matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  v.removeAttribute('autoplay'); v.pause(); v.controls = true;
})();
</script>
` : ''}</body>
</html>
`;
}

function storeButton() {
  if (APP_STORE_URL) {
    return `<a class="store" href="${APP_STORE_URL}"><span><small>Download on the</small><b>App Store</b></span></a>
<p>For iPhone · iOS 16 or later</p>`;
  }
  return `<span class="store" aria-disabled="true"><span><small>Coming soon to the</small><b>App Store</b></span></span>
<p>For iPhone · iOS 16 or later</p>`;
}

const features = [
  ['Lift waits', 'When people using the app ride a chair, it times how long they stood in line. Once three people have come through the same lift in the last 15 minutes, you get a number. A blank means not enough people yet, not a short line.'],
  ['Lift status', 'Which lifts are running or on hold, and how old the report is. Anything older than 15 minutes gets dropped instead of left on screen.'],
  ['The map', 'Lifts and trails for both sides are stored on the phone, so the map still works with one bar at the top of Siberia.'],
  ['Your day', 'Record with GPS and see every chair and run afterwards, or replay it on the map. The track stays on your phone, and you can export it as GPX.'],
  ['Alerts', 'Get a notification when a lift opens, so you are not refreshing the mountain report from the Gold Coast deck.'],
];

function home() {
  return page({
    path: '/',
    title: 'KT Times · Lift waits for Palisades Tahoe',
    description: 'Lift waits, lift status and an offline trail map for Palisades Tahoe and Alpine, on iPhone.',
    body: `<section class="hero"><div class="wrap">
<div class="pitch">
<h1>Know the line <em>before you ride.</em></h1>
<p class="lede">Lift waits for Palisades and Alpine, timed by the phones of people actually standing in line. Check KT&#8209;22 before you ski down to it.</p>
<div class="cta">${storeButton()}</div>
<p class="web">Not on your phone? <a href="/lifts/">See today's lifts in your browser</a>.</p>
</div>
</div></section>
<section class="show"><video src="/assets/showcase.mp4?v=lift-board-2" poster="/assets/showcase.jpg?v=lift-board-2" tabindex="0" autoplay muted loop playsinline preload="auto" width="1920" height="1080" aria-label="KT Times demonstration with example wait times. See how skiers contribute live lift waits, sort by wait time, check the map and replay a ski day."></video></section>
<section class="what"><div class="wrap">
<h2>What's in it</h2>
<dl>
${features.map(([h, p]) => `<div><dt>${h}</dt><dd>${p}</dd></div>`).join('\n')}
</dl>
<p class="privacy-note">You don't have to share anything to see waits. Sharing starts off. You can choose to contribute lift activity, wait times and hourly pass counts. Your full GPS route stays on your phone. The details are in the <a href="/privacy/">privacy policy</a>, and what each number means is on the <a href="/support/">support page</a>.</p>
</div></section>`,
  });
}

function doc(file, path, title, description, contact) {
  let md = readFileSync(join(root, file), 'utf8');
  // The first heading becomes the page title, and the line under it the byline.
  const [, heading] = md.match(/^#\s+(.*)$/m);
  md = md.replace(/^#\s+.*\n+/, '');
  const firstPara = md.split('\n\n')[0];
  md = md.slice(firstPara.length);
  const links = [];
  const content = markdown(md).replace(/<h2>(.*?)<\/h2>/g, (_, text) => {
    const id = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    links.push(`<a href="#${id}">${text}</a>`);
    return `<h2 id="${id}" tabindex="-1">${text}</h2>`;
  });
  return page({
    path, title, description,
    body: `<article class="doc">
<h1>${inline(heading.replace(/^KT Times /, '').replace(/^./, c => c.toUpperCase()))}</h1>
<p class="meta">${inline(firstPara)}</p>
${contact ?? ''}
<nav class="topics" aria-label="On this page">${links.join('')}</nav>
${content}
</article>`,
  });
}

// The web edition at /lifts/ runs the app's own Web/ code with recording,
// My day and traffic switched off (see webEdition in Web/board.js).
function webEdition(out) {
  const dir = join(out, 'lifts');
  mkdirSync(dir);
  for (const file of readdirSync(join(root, 'Web'))) {
    if (file === 'index.html' || file === 'welcome.js' || file === 'day-preview.js' || !/\.(js|css|json|jpg|svg|woff|txt)$/.test(file)) continue;
    cpSync(join(root, 'Web', file), join(dir, file));
  }
  const config = JSON.stringify({ appStore: APP_STORE_URL });
  const html = readFileSync(join(root, 'Web', 'index.html'), 'utf8')
    .replace('<title>KT Times</title>', `<title>Lifts · KT Times</title><meta name="description" content="Lift status, waits and the trail map for Palisades Tahoe and Alpine."><link rel="canonical" href="https://${DOMAIN}/lifts/"><link rel="icon" href="/assets/logo.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">`)
    .replace('<script src="boot.js">', `<script>window.KTTimesWeb=${config}</script><script src="boot.js">`);
  if (!html.includes('window.KTTimesWeb')) throw new Error('Web/index.html changed: could not add the web edition flag.');
  writeFileSync(join(dir, 'index.html'), html);
}

export function build(out = join(root, '_site')) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'assets'), join(out, 'assets'), { recursive: true });
  writeFileSync(join(out, 'index.html'), home());
  webEdition(out);
  mkdirSync(join(out, 'privacy'));
  writeFileSync(join(out, 'privacy', 'index.html'), doc('PRIVACY.md', '/privacy/', 'Privacy policy · KT Times',
    'How KT Times uses GPS, what stays on your iPhone, what you can share and how to delete recordings and reports.'));
  mkdirSync(join(out, 'support'));
  writeFileSync(join(out, 'support', 'index.html'), doc('SUPPORT.md', '/support/', 'Support · KT Times',
    'How to record a ski day, read lift waits, replay a run and manage shared reports in KT Times.',
    `<div class="contact"><p><strong>Need help?</strong> Email <a href="mailto:${SUPPORT_EMAIL}?subject=KT%20Times%20support">${SUPPORT_EMAIL}</a>.</p></div>`));
  writeFileSync(join(out, '404.html'), page({
    path: '/404.html', title: 'Page not found · KT Times', description: 'This page does not exist.',
    body: `<article class="doc"><h1>Page not found</h1><p>That page doesn’t exist. Try the <a href="/">home page</a>, <a href="/support/">support</a> or the <a href="/privacy/">privacy policy</a>.</p></article>`,
  }));
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  console.log('Built', build(i > 0 ? resolve(process.argv[i + 1]) : undefined));
}
