import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { execSync } from 'node:child_process';

// The build's id: the commit (GitHub Actions sets GITHUB_SHA) and when it was built. The page
// compares it with version.json on open, so the home-screen app always runs the latest push.
function commit(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'local';
  }
}
const build = { id: `${commit()}-${Date.now()}`, commit: commit(), branch: process.env.GITHUB_REF_NAME ?? 'local', time: new Date().toISOString() };

const versionFile: Plugin = {
  name: 'version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(build) });
  },
};

// `npm run build` makes the GitHub Pages build (relative paths, so it works from any folder).
// `npm run build:single` makes one self-contained index.html (for sharing as a single page).
export default defineConfig(({ mode }) => ({
  base: './',
  define: { __BUILD__: JSON.stringify(build) },
  plugins: mode === 'single' ? [viteSingleFile()] : [versionFile],
  publicDir: mode === 'single' ? false : 'public',
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist', chunkSizeWarningLimit: 2000 },
}));
