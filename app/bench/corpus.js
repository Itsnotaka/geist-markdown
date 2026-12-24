// The document every contender gets: the kind a coding assistant writes, about half of it code.
// Sentences and code are put together at random from these words, always the same for the same seed. Repeated text would
// compress to nothing, and browsers and highlighters would remember it, which no real document lets them do.
const list = words => words.trim().split(/\s+/)
const nouns = list(`request session cache handler query index row column table migration worker queue message retry timeout budget
  client server response payload header token cookie route middleware component render layout tree node event listener promise
  stream buffer chunk socket pool connection transaction lock snapshot replica shard backup schema field value default limit
  cursor page result error log trace metric alert threshold deploy release branch commit review test fixture mock build bundle
  module import dependency version package config flag secret permission role user account team invoice order cart product price
  discount address region zone latency throughput memory allocation process thread signal shutdown startup`)
const verbs = list(`reads writes keeps drops moves copies checks blocks retries returns skips loads flushes closes opens splits
  merges sorts filters counts limits delays repeats replaces measures reports hides changes needs breaks slows fixes covers`)
const how = list(`slow stale shared nested pending remote local empty partial duplicate missing large small recent old internal
  public private cold warm safe broken unused optional required separate single noisy idle busy final`)
const links = [', which means that', ' because', ', so', ' while', ' until', ' unless', ', but', ' and', ' even though', ' whenever']
const starts = ['In practice', 'Today', 'At the median', 'Under load', 'On a cold start', 'After a deploy', 'Most of the time', 'In production', 'Since March', 'For now']
const tasks = ['Move', 'Split', 'Cache', 'Remove', 'Measure', 'Replace', 'Test', 'Rename', 'Check', 'Fix', 'Limit', 'Merge']
const types = ['string', 'number', 'boolean', 'Date', 'string[]', 'Response', 'unknown']

function writer(seed) {
  let state = seed * 7919 + 17
  const random = n => {       // mulberry32
    state = state + 0x6d2b79f5 | 0
    let t = Math.imul(state ^ state >>> 15, 1 | state)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) % n
  }
  const pick = from => from[random(from.length)]
  const cap = word => word[0].toUpperCase() + word.slice(1)
  const noun = () => pick(nouns), name = () => noun() + cap(noun()), type = () => cap(noun()) + cap(noun())
  const times = (least, most, write) => Array.from({ length: least + random(most - least + 1) }, (_, i) => write(i))

  const plain = () => `the ${pick(how)} ${noun()} ${pick(verbs)} ${pick(['the', 'every', 'one', 'its', 'another'])} ${noun()}`
  const marked = () => pick([
    () => `the **${pick(how)} ${noun()}** ${pick(verbs)} the ${noun()}`,
    () => `\`${name()}\` ${pick(verbs)} the ${pick(how)} ${noun()}`,
    () => `the _${noun()}_ ${pick(verbs)} ${2 + random(98)} of them`,
    () => `[the ${noun()} ${noun()}](https://example.com/${noun()}/${random(9000)}) ${pick(verbs)} a ${noun()}`,
  ])()
  const clause = () => random(3) ? plain() : marked()
  const sentence = () => {
    const text = clause() + (random(3) ? pick(links) + ' ' + clause() : '')
    return (random(4) ? /^[a-z]/.test(text) ? cap(text) : text : `${pick(starts)}, ${text}`) + '.'
  }
  const paragraph = () => times(2, 4, sentence).join(' ')
  const value = () => pick([() => `"${noun()} ${noun()}"`, () => `${random(5000)}`, () => `${name()}.${noun()}`, () => `${name()}(${noun()}, ${random(90)})`, () => 'null', () => 'true'])()
  const statement = () => pick([
    () => `  const ${name()} = await ${noun()}.${noun()}(${value()}, { ${noun()}: ${value()} });`,
    () => `  if (!${name()}) return new Response("${noun()} ${noun()}", { status: ${400 + random(100)} });`,
    () => `  for (const ${noun()} of ${name()}) ${name()}.push(${value()});`,
    () => `  let ${name()} = ${value()}; // ${plain()}`,
    () => `  ${name()}.${noun()} = \`${noun()}:\${${name()}}\`;`,
    () => `  // ${plain()}`,
    () => `  const ${noun()} = ${name()}.map(${noun()} => ${name()}(${noun()}, ${value()}));`,
  ])()

  const blocks = {
    prose: paragraph,
    bullets: () => times(3, 5, i => `${i === 2 ? '  ' : ''}- ${random(3) ? sentence() : `**${cap(noun())}:** ${clause()}`}`).join('\n'),
    steps: () => times(2, 4, i => `${i + 1}. ${cap(clause())}`).join('\n'),
    quote: () => `> ${sentence()}`,
    table: () => [`| ${cap(noun())} | Before | After |`, '| --- | --- | --- |', ...times(2, 5, () => `| ${cap(pick(how))} ${noun()} | ${random(900)} ms | ${random(90)} ms |`)].join('\n'),
    ts: () => `\`\`\`ts\n${pick([
      () => `export async function ${name()}(${noun()}: ${pick(types)}): Promise<${type()}> {\n${times(3, 7, statement).join('\n')}\n  return { ${noun()}, ${noun()}: ${value()} };\n}`,
      () => `interface ${type()} {\n${times(3, 6, () => `  ${noun()}${random(4) ? '' : '?'}: ${pick(types)}`).join('\n')}\n}\n\nexport const ${name()} = (${noun()}: ${type()}) => {\n${times(2, 4, statement).join('\n')}\n}`,
      () => `import { ${name()}, ${name()} } from "./${noun()}"\n\nclass ${type()} extends ${type()} {\n${times(2, 4, () => `  private ${name()} = ${value()}`).join('\n')}\n}`,
    ])()}\n\`\`\``,
    sql: () => `\`\`\`sql\nSELECT ${noun()}, COUNT(*) AS ${noun()} FROM ${noun()}_${noun()} -- ${plain()}\nWHERE ${noun()} > '2026-${10 + random(3)}-${10 + random(19)}' AND ${noun()} = ${random(900)}\nGROUP BY ${noun()} ORDER BY ${noun()} DESC LIMIT ${10 + random(90)};\n\`\`\``,
    diff: () => `\`\`\`diff\n${times(1, 3, () => `- ${statement().trim()}\n+ ${statement().trim()}`).join('\n')}\n\`\`\``,
  }
  const title = () => `${pick(tasks)} the ${pick(how)} ${noun()} ${noun()}`
  return () => [`## ${title()}`, ...['prose', 'bullets', 'ts', 'prose', 'table', 'steps', 'sql', 'quote', 'ts', 'diff'].map(kind => blocks[kind]())].join('\n\n')
}

// At most `size` characters.
export function corpus(size, seed = 0) {
  const section = writer(seed)
  let md = `# A faster service, plan ${seed + 1}\n\n`
  while (md.length < size) md += section() + '\n\n'
  return md.slice(0, size).trimEnd()
}

// Places to type a word, spread over the document: between two words of prose or code.
export function places(md, count) {
  const all = [...md.matchAll(/[a-z] (?=[a-z])/g)].map(m => m.index + 2)
  return Array.from({ length: count }, (_, i) => all[Math.floor(all.length * (i + .5) / count)])
}
