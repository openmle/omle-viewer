// The viewer resolves @openmle/omle to the engine's TypeScript source in
// omle.js/, the npm workspace beside it, rather than to its built dist/: dev,
// tests and both builds then run the engine as it stands in this repository,
// with no build step to remember, and edits hot-reload under `npm run dev`.
//
// Type checking reads the engine's built declarations instead (the workspace
// link, omle.js/dist/index.d.ts), which `npm run typecheck` builds first: the
// engine's source is checked by its own tsconfig, not the viewer's.

import path from 'node:path';
import type { UserConfig } from 'vite';

export function omleJsConfig(projectRoot: string): UserConfig {
  return {
    resolve: {
      alias: { '@openmle/omle': path.join(projectRoot, 'omle.js/src/index.ts') },
    },
    // The alias points at source, so stop vite pre-bundling the workspace
    // package's dist/ and serving that instead.
    optimizeDeps: { exclude: ['@openmle/omle'] },
  };
}
