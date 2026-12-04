import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/index.ts';

for (const [method, url, expectedStatus, expectedBody] of [
  ['GET', '/healthz', 200, { status: 'ok' }],
  ['GET', '/missing', 404, { error: 'not_found' }],
  ['POST', '/healthz', 404, { error: 'not_found' }],
]) {
  test(method + ' ' + url, () => {
    const response = {
      writeHead(status, headers) {
        assert.equal(status, expectedStatus);
        assert.equal(headers['content-type'], 'application/json; charset=utf-8');
      },
      end(body) {
        assert.deepEqual(JSON.parse(body), expectedBody);
      },
    };
    assert.equal(createApp().emit('request', { method, url }, response), true);
  });
}
