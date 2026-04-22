#!/usr/bin/env node
// Coverage gate: every live feature ID in features.md has a matching test title,
// and every ID-shaped token in test titles points to a live feature.
//
// Feature IDs: /\b[A-Z]\d+\b/
// Retired features: lines that start with `<ID>: [removed]` are ignored.
// Smoke tests contain no ID tokens, so they're neither required nor rejected.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const FEATURES = join(ROOT, 'features.md');
const TEST_DIR = join(ROOT, 'tests/e2e');

const ID_RE = /\b([A-Z]\d+)\b/g;

function parseFeatures(text) {
  const live = new Set();
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Z]\d+)\s*:\s*(.*)$/);
    if (!m) continue;
    const [, id, body] = m;
    if (/^\[removed\]/i.test(body.trim())) continue;
    live.add(id);
  }
  return live;
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.spec\.ts$/.test(name)) out.push(p);
  }
  return out;
}

function extractTestTitles(src) {
  const titles = [];
  // Matches test('...'), test("..."), test.skip('...'), test.only('...'), etc.
  const re = /\btest(?:\.\w+)?\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;
  let m;
  while ((m = re.exec(src))) titles.push(m[2]);
  return titles;
}

function main() {
  const features = parseFeatures(readFileSync(FEATURES, 'utf8'));
  const specFiles = walk(TEST_DIR);
  const idToTests = new Map();
  const testIdRefs = new Map();

  for (const file of specFiles) {
    const src = readFileSync(file, 'utf8');
    for (const title of extractTestTitles(src)) {
      const ids = [...title.matchAll(ID_RE)].map((m) => m[1]);
      if (ids.length === 0) continue;
      for (const id of ids) {
        if (!idToTests.has(id)) idToTests.set(id, []);
        idToTests.get(id).push({ file, title });
        if (!testIdRefs.has(`${file}::${title}`)) testIdRefs.set(`${file}::${title}`, ids);
      }
    }
  }

  const errors = [];

  for (const id of features) {
    if (!idToTests.has(id)) {
      errors.push(`feature ${id} has no matching test (searched ${specFiles.length} spec files)`);
    }
  }

  for (const [id] of idToTests) {
    if (!features.has(id)) {
      errors.push(`test references missing feature ${id} (not present in features.md)`);
    }
  }

  if (errors.length > 0) {
    for (const e of errors) console.error(`check:features — ${e}`);
    process.exit(1);
  }

  console.log(`check:features ok — ${features.size} features, ${idToTests.size} covered`);
}

main();
