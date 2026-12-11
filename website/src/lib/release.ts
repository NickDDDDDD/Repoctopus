import product from '../../../package.json';

export const version = product.version;
export const openSpecPackage = `@fission-ai/openspec@${product.dependencies['@fission-ai/openspec']}`;
const repo = 'https://github.com/NickDDDDDD/Repoctopus';
export const release = `${repo}/releases/tag/v${version}`;
export const download = `${repo}/releases/download/v${version}`;
export const cliPackage = `repoctopus-${version}.tgz`;
export const desktopPackage = `Repoctopus-Desktop-${version}-x64-Setup.exe`;
