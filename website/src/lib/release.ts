import product from '../../../package.json';

const publishedTag = process.env.REPOCTOPUS_DOCS_RELEASE_TAG;
if (publishedTag && !/^v\d+\.\d+\.\d+$/u.test(publishedTag)) {
  throw new Error('Product documentation requires a numeric published version tag');
}
export const version = publishedTag?.slice(1) ?? product.version;
export const openSpecPackage = `@fission-ai/openspec@${product.dependencies['@fission-ai/openspec']}`;
const repo = 'https://github.com/NickDDDDDD/Repoctopus';
export const release = `${repo}/releases/tag/v${version}`;
export const download = `${repo}/releases/download/v${version}`;
export const cliPackage = `repoctopus-${version}.tgz`;
export const desktopPackage = `Repoctopus-Desktop-${version}-x64-Setup.exe`;
