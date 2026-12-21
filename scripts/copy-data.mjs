// Derleme sonrası: veri klasörü, SQL göçleri ve komut manifestini dist/ altına kopyalar
import { cp, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';

await mkdir('dist/data', { recursive: true });
if (existsSync('data')) await cp('data', 'dist/data', { recursive: true });
await cp('db', 'dist/db', { recursive: true });
if (existsSync('src/commands/manifest.json')) await cp('src/commands/manifest.json', 'dist/src/commands/manifest.json');
console.log('✅ veri dosyaları kopyalandı');
