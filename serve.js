// Tiny static server, Node built-ins only. `node serve.js [port]` (default
// 8080), listens on all addresses so a phone in the same Wi-Fi can open it,
// and prints the addresses. Serves only index.html, style.css and files in
// src/; everything else is a 404. No way out of the folder.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(ROOT, 'src');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// Split a request path into safe segments. Returns null when the path is not
// safe to use at all: bad percent codes, backslashes, NUL bytes, '.' or '..'
// segments (so `/src/../package.json`, `/%2e%2e/...` and `/%5c` are out).
function safeSegments(rawUrl) {
  let pathname;
  try {
    pathname = new URL(rawUrl, 'http://local').pathname;
  } catch {
    return null;
  }
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null; // bad percent code
  }
  if (decoded.includes('\\') || decoded.includes('\0')) return null;
  const parts = decoded.split('/');
  for (const part of parts) {
    if (part === '.' || part === '..') return null;
    if (part === '' ) continue; // empty around leading / or //
    if (part.includes(':')) return null; // no drive letters or schemes
  }
  return parts.filter((p) => p !== '');
}

// The file to serve for a request path, or null (a 404).
function resolveFile(segments) {
  if (segments === null) return null;
  if (segments.length === 0 || (segments.length === 1 && segments[0] === 'index.html')) {
    return path.join(ROOT, 'index.html');
  }
  if (segments.length === 1 && segments[0] === 'style.css') {
    return path.join(ROOT, 'style.css');
  }
  if (segments[0] !== 'src' || segments.length < 2) return null;
  const file = path.resolve(SRC_DIR, ...segments.slice(1));
  if (file === SRC_DIR || !file.startsWith(SRC_DIR + path.sep)) return null;
  return file;
}

export function createServer() {
  return http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
      res.end(req.method === 'HEAD' ? undefined : 'method not allowed');
      return;
    }
    const segments = safeSegments(req.url ?? '');
    const file = resolveFile(segments);
    if (file === null) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : 'not found');
      return;
    }
    fs.stat(file, (statErr, stat) => {
      if (statErr !== null || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(req.method === 'HEAD' ? undefined : 'not found');
        return;
      }
      const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.readFile(file, (readErr, data) => {
        if (readErr !== null) {
          // Headers are already sent; end the connection without a body.
          res.destroy();
          return;
        }
        res.end(data);
      });
    });
  });
}

// Run directly: node serve.js [port]
const isMain = process.argv[1] !== undefined
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  let port = 8080;
  if (process.argv[2] !== undefined) {
    const n = Number(process.argv[2]);
    if (!Number.isInteger(n) || n < 1 || n > 65535) {
      console.error('usage: node serve.js [port]');
      process.exit(1);
    }
    port = n;
  }
  const server = createServer();
  server.on('error', (err) => {
    console.error(`could not start the server: ${err.message}`);
    process.exit(1);
  });
  server.listen(port, () => {
    console.log(`Serving on http://localhost:${port}/`);
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list ?? []) {
        if (a.family === 'IPv4' && !a.internal) {
          console.log(`On your network: http://${a.address}:${port}/`);
        }
      }
    }
  });
}