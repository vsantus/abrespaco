import {copyFile} from 'node:fs/promises';
await copyFile(new URL('../src/preload.cjs',import.meta.url),new URL('../dist/preload.cjs',import.meta.url));

await copyFile(new URL('../assets/abrespaco.ico',import.meta.url),new URL('../dist/abrespaco.ico',import.meta.url));
