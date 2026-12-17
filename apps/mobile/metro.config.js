const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

// Monorepo: the workspace packages (@hl/*) are consumed from their built `dist` through their
// `exports` map (the same as apps/web), so `pnpm turbo run build --filter=@hl/mobile^...` comes
// first. Metro has to watch the workspace root and look for hoisted modules in its node_modules.
const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
config.resolver.unstable_enablePackageExports = true;

module.exports = config;
