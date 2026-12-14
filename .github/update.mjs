import { readFileSync, writeFileSync } from 'node:fs';

const author = 'mahilmanoharan';
const headers = { Accept: 'application/vnd.github+json' };
if (process.env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;

async function github(path) {
  const res = await fetch('https://api.github.com/' + path, {
    headers, signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}`);
  const data = await res.json();
  if (data.incomplete_results) throw new Error('Incomplete GitHub search. Keeping previous profile.');
  return data;
}

async function search(type, filters, page = 1, size = 1) {
  const q = encodeURIComponent(`author:${author} is:public ${filters}`.trim());
  const result = await github(`search/${type}?q=${q}&per_page=${size}&page=${page}`);
  if (!Number.isSafeInteger(result.total_count)) throw new Error('Missing GitHub count');
  return result;
}

const commits = await search('commits', '');
const pulls = await search('issues', 'is:pr');
const merged = await search('issues', 'is:pr is:merged', 1, 100);
if (merged.total_count > 1000) throw new Error('Split PR search by date before refreshing more than 1,000 results.');

// These contributions are public on the profile by choice, independent of PR search.
const featured = new Map([
  ['dth-ios', 'The Daily Tar Heel'],
  ['scalpel-app-team-carolina', 'Scalpel']
]);
const owners = new Set(featured.keys());
for (let page = 1; page === 1 || (page - 1) * 100 < merged.total_count; page++) {
  const batch = page === 1 ? merged : await search('issues', 'is:pr is:merged', page, 100);
  if (batch.items.length !== Math.min(100, merged.total_count - 100 * (page - 1))) throw new Error('PR results changed during refresh');
  for (const pr of batch.items) {
    const owner = new URL(pr.repository_url).pathname.split('/')[2];
    if (!/^[a-z0-9-]+$/i.test(owner)) throw new Error('Invalid owner');
    owners.add(owner.toLowerCase());
  }
}

const links = [];
for (const owner of [...owners].sort()) {
  const account = await github('users/' + owner);
  if (account.type !== 'Organization') continue;
  if (!Number.isSafeInteger(account.id)) throw new Error('Missing organization ID');
  const label = featured.get(owner) ?? (owner === 'pearlhacks' ? 'Pearl Hacks' : '@' + owner);
  const query = encodeURIComponent(`is:pr is:merged is:public author:${author} org:${owner}`);
  const href = featured.has(owner)
    ? `https://github.com/${account.login}`
    : `https://github.com/search?type=pullrequests&amp;q=${query}`;
  links.push(`<a href="${href}"><img src="https://avatars.githubusercontent.com/u/${account.id}?s=64" width="22" height="22" align="absmiddle" alt="">&nbsp;${label.replaceAll(' ', '&nbsp;')}</a>`);
}

const metrics = [
  ['Public commits', commits.total_count],
  ['Pull requests', pulls.total_count],
  ['Merged PRs', merged.total_count]
];
const label = metrics.map(([title, n]) => n + ' ' + title.toLowerCase().replace('prs', 'PRs')).join(', ');
const readme = readFileSync('README.md', 'utf8');
const marker = /<!-- organizations:start -->[\s\S]*?<!-- organizations:end -->/;
if (!marker.test(readme)) throw new Error('Missing organization markers in README.md');
const row = links.length ? `<p align="center">Contributed to &emsp; ${links.join(' &emsp;&emsp; ')} </p>\n` : '';
const updated = readme.replace(marker, `<!-- organizations:start -->\n${row}<!-- organizations:end -->`)
  .replace(/(src="assets\/stats-light\.svg"[^>]* alt=")[^"]*"/, `$1${label}"`);

for (const [theme, ink, muted, border] of [
  ['dark', '#f0f6fc', '#a2abb6', '#353c45'],
  ['light', '#1f2328', '#505b68', '#d1d9e0']
]) {
  const columns = metrics.map(([title, n], i) => `  <g transform="translate(${110 + i * 220} 0)">
    <text y="39" font-size="26" font-weight="600" fill="${ink}">${n.toLocaleString('en-US')}</text>
    <text y="63" font-size="15" fill="${muted}">${title}</text>
  </g>`);
  writeFileSync(`assets/stats-${theme}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="660" height="86" viewBox="0 0 660 86" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, Arial, sans-serif" text-anchor="middle">
  <title>${label}</title>
  <style>@media(max-width: 480px) { text:last-child { font-size: 20px } text:first-child { font-size: 30px } }</style>
  <rect x=".5" y=".5" width="659" height="85" rx="7" fill="none" stroke="${border}"/>
  <path d="M220 18v50M440 18v50" stroke="${border}"/>
${columns.join('\n')}
</svg>\n`);
}
writeFileSync('README.md', updated);
console.log(label, links.length, 'organizations');
