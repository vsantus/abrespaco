import assert from 'node:assert/strict';
import {diagnoseWindows} from '../dist/windows-diagnostic.js';
assert.equal(process.platform,'win32');
const result=await diagnoseWindows(new AbortController().signal,()=>{});
assert.equal(result.cancelled,false,'The read-only run did not complete');
assert.ok(result.counts.cpu>=6,'No useful Windows CPU measurements');
assert.ok(result.counts.ram>=6,'No useful Windows memory measurements');
console.log('Windows diagnostic verified:', JSON.stringify({sampleCount:result.samples,counts:result.counts,duration:result.durationSeconds}));
