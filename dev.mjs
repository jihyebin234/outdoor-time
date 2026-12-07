import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from './api/config.js';
import crowd from './api/crowd.js';
import events from './api/events.js';

const root = fileURLToPath(new URL('./public/', import.meta.url));
const routes = new Map([['/api/config', config], ['/api/crowd', crowd], ['/api/events', events]]);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const handler = routes.get(url.pathname);
    if (handler) {
      const query = Object.fromEntries(url.searchParams);
      await handler({ method: request.method, query }, {
        setHeader: (name, value) => response.setHeader(name, value),
        status(code) {
          response.statusCode = code;
          return this;
        },
        json(value) {
          response.setHeader('Content-Type', types['.json']);
          response.end(JSON.stringify(value));
        }
      });
      return;
    }
    const name = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = resolve(root, '.' + name);
    if (!file.startsWith(resolve(root) + sep)) {
      response.writeHead(404).end();
      return;
    }
    const type = types[extname(file)];
    if (!type) {
      response.writeHead(404).end();
      return;
    }
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': type }).end(body);
  } catch (error) {
    response.writeHead(['ENOENT', 'EISDIR'].includes(error.code) ? 404 : 500).end();
  }
});

const port = Number(process.env.PORT || 4173);
server.listen(port, '127.0.0.1', () => process.stdout.write('http://localhost:' + port + '\n'));
