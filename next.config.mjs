export default {
  output: 'export',
  experimental: { inlineCss: true },
  // harfbuzzjs imports Node's "module" on a path browsers never run
  turbopack: { resolveAlias: { module: { browser: './app/empty.js' } } },
}
