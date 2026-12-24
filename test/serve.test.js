import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../serve.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PKG = readFileSync(path.join(ROOT, '..', 'package.json'), 'utf8');

let server;
let port;

test('server setup', async () => {
  server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  port = server.address().port;
});

test.after(() => {
  server?.close();
});

// Raw request with the path exactly as given, so percent codes and dot
// segments reach the server untouched (fetch and URL would normalise some).
function request(reqPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: reqPath, method }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        type: res.headers['content-type'] ?? '',
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('serves the page with the right content type', async () => {
  const res = await request('/');
  assert.equal(res.status, 200);
  assert.match(res.type, /^text\/html/);
  assert.match(res.body, /id="game"/);
});

test('serves style.css and the ui modules', async () => {
  const css = await request('/style.css');
  assert.equal(css.status, 200);
  assert.match(css.type, /^text\/css/);
  for (const p of ['/src/ui/main.js', '/src/ui/view.js', '/src/ui/render.js', '/src/data.js', '/src/game.js']) {
    const res = await request(p);
    assert.equal(res.status, 200, p);
    assert.match(res.type, /^text\/javascript/, p);
  }
});

test('HEAD works and has no body', async () => {
  const res = await request('/', 'HEAD');
  assert.equal(res.status, 200);
  assert.match(res.type, /^text\/html/);
  assert.equal(res.body, '');
});

test('other methods are refused', async () => {
  const res = await request('/', 'POST');
  assert.equal(res.status, 405);
});

test('only the whitelisted files are served', async () => {
  for (const p of ['/package.json', '/serve.js', '/SPEC.md', '/test/view.test.js', '/src', '/src/', '/nope.js', '/src/nope.js']) {
    const res = await request(p);
    assert.equal(res.status, 404, p);
  }
});

test('plain dot segments cannot get out of the folder', async () => {
  // (URL parsing already folds '/..' and '/src/..' to the root, which is a
  // plain request for index.html and safe; these reach the server as given.)
  for (const p of ['/src/../package.json', '/../package.json', '/src/./../serve.js']) {
    const res = await request(p);
    assert.notEqual(res.status, 200, p);
    assert.ok(!res.body.includes(PKG.slice(0, 40)), p); // no package.json content
  }
});

test('encoded dot segments cannot get out either', async () => {
  for (const p of [
    '/%2e%2e/package.json',
    '/src/%2e%2e/package.json',
    '/src/%2e%2e/%2e%2e/package.json',
    '/src/..%2fpackage.json',
    '/src/ui/%2e%2e/%2e%2e/serve.js',
  ]) {
    const res = await request(p);
    assert.notEqual(res.status, 200, p);
    assert.ok(!res.body.includes(PKG.slice(0, 40)), p);
  }
});

test('backslashes and drive tricks are refused', async () => {
  for (const p of [
    '/%5c..%5cpackage.json',
    '/src\\..\\package.json',
    '/C:/Windows/win.ini',
    '/%43%3a/window.ini',
  ]) {
    const res = await request(p);
    assert.notEqual(res.status, 200, p);
  }
});

test('bad percent codes are refused, not crashed on', async () => {
  for (const p of ['/%', '/src/%zz', '/src/ui/%e0%A0', '/%%34', '/src/main.js%']) {
    const res = await request(p);
    assert.ok(res.status >= 400 && res.status < 500, `${p} gave ${res.status}`);
    assert.notEqual(res.status, 200);
  }
});

test('the server still answers good requests after the bad ones', async () => {
  const res = await request('/src/ui/main.js');
  assert.equal(res.status, 200);
  assert.match(res.body, /requestAnimationFrame/);
});