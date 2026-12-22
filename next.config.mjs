export default {
  output: 'export',
  // harfbuzzjs imports Node's "module" on a path browsers never run
  turbopack: { resolveAlias: { module: { browser: './app/empty.js' } } },
}
