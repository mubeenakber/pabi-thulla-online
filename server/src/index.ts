import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function createApp() {
  return createServer((request, response) => {
    const isHealthCheck = request.method === 'GET' && request.url === '/healthz';
    response.writeHead(isHealthCheck ? 200 : 404, {
      'content-type': 'application/json; charset=utf-8',
    });
    response.end(JSON.stringify(isHealthCheck ? { status: 'ok' } : { error: 'not_found' }));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }
  const { createOnlineApp } = await import('./online.js');
  const app = await createOnlineApp();
  await app.listen(port, process.env.HOST ?? '127.0.0.1');
}
