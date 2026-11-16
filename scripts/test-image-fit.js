import assert from 'node:assert/strict';
import { fitInside } from '../utils/imageFit.js';

assert.deepEqual(fitInside(2000, 1000, 800), { width: 800, height: 400 });
assert.deepEqual(fitInside(1000, 2000, 800), { width: 400, height: 800 });
assert.deepEqual(fitInside(600, 400, 800), { width: 600, height: 400 });
assert.deepEqual(fitInside(800, 800, 800), { width: 800, height: 800 });

console.log('image fit ok');
