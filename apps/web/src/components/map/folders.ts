import { dirname } from '@debrief/core';

/** Prefer the first meaningful directory so `src/auth/x.ts` clusters under `src/auth`. */
export function clusterKey(path: string): string {
  const dir = dirname(path);
  if (!dir || dir === '.') return '';
  const parts = dir.split('/').filter(Boolean);
  if (parts.length <= 2) return dir;
  return parts.slice(0, 2).join('/');
}

export function folderLabel(key: string): string {
  return key || '(root)';
}
