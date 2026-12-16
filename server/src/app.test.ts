import assert from 'node:assert/strict';
import { app } from './app.js';
assert.equal(typeof app, 'function');
console.log('server smoke test passed');
