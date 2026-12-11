// Downloads FIU's buildings, roads and water from OpenStreetMap
// and saves them to public/fiu-map.json so the game loads fast.
// Run with:  npm run fetch-map

import { mkdir, writeFile } from 'node:fs/promises';
import { OVERPASS_URLS, buildQuery } from '../src/config.js';

const query = buildQuery();

for (const url of OVERPASS_URLS) {
  try {
    console.log(`Downloading FIU map data from ${url} ...`);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data.elements)) {
      throw new Error(data.error || data.remark || 'server sent no map data');
    }
    await mkdir('public', { recursive: true });
    await writeFile('public/fiu-map.json', JSON.stringify(data));
    const count = (tag) => data.elements.filter((e) => e.tags && e.tags[tag]).length;
    console.log(`Saved public/fiu-map.json: ${count('building')} buildings, ${count('highway')} roads/paths.`);
    process.exit(0);
  } catch (err) {
    console.warn(`  Failed: ${err.message}`);
  }
}

// With --soft (used by `npm run build`), a failed download doesn't stop the build:
// the game then downloads the map live in the browser instead.
if (process.argv.includes('--soft')) {
  console.warn('Map download failed; continuing without public/fiu-map.json (the game will load it live).');
  process.exit(0);
}
console.error('Could not download the map. Check your internet connection and try again in a minute.');
process.exit(1);
