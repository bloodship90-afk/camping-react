import { mkdir, copyFile } from 'node:fs/promises';
if (process.env.VERCEL_ENV !== 'preview' || process.env.VERCEL_GIT_COMMIT_REF !== 'family-device-preview') {
  throw new Error('This demo can only be built for its dedicated preview branch.');
}
await mkdir('dist', { recursive: true });
await copyFile('preview-family-device/index.html', 'dist/index.html');
