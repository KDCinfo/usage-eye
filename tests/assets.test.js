// The page's links to its own files carry package.json's version, so a release reaches returning
// visitors' browsers whole (a cached app.js with a new index.html would break the page).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// The files the page loads that change with the app (Vue's file name carries its own version).
const OWN_FILES = ['app.css', 'forecast.js', 'chart.js', 'app.js'];

test('each of the page\'s own files is linked with package.json\'s version', () => {
  for (const file of OWN_FILES) {
    const links = html.match(new RegExp(`(?:src|href)="${file.replace('.', '\\.')}(\\?v=[^"]*)?"`, 'g')) || [];
    assert.equal(links.length, 1, `${file} is linked once`);
    assert.ok(links[0].endsWith(`${file}?v=${version}"`), `${file} carries ?v=${version}, not ${links[0]}`);
  }
});
