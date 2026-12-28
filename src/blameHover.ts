import * as v from 'vscode'
import { authoredAt, type Attribution, type details } from './git/blame'
import { translate, type Locale } from './i18n'
import { relative } from './time'

export type LineAction = 'graph' | 'diff' | 'copy' | 'history'

// Commit and source text occupy untrusted Markdown blocks. Only the fixed
// command links below receive a capability for the currently attributed line.
export function blameHover(
  item: Attribution,
  extra: Awaited<ReturnType<typeof details>>,
  key: string,
  locale: Locale
) {
  const heading = new v.MarkdownString('', true)
  heading.appendMarkdown('$(git-commit) **').appendText(item.id.slice(0, 8)).appendMarkdown('**  ·  ')
  heading.appendText(item.author)
  if (item.email) heading.appendText(' <' + item.email + '>')
  heading.appendMarkdown('  \n$(clock) ').appendText(relative(item.date, locale) + ' · ' + authoredAt(item))
  const description = new v.MarkdownString()
  description.appendMarkdown('**').appendText(item.title.slice(0, 500)).appendMarkdown('**')
  if (extra.body) description.appendMarkdown('\n\n').appendText(extra.body)
  if (extra.files) {
    description
      .appendMarkdown('  \n')
      .appendText(
        translate(locale, extra.files === 1 ? '{0} file changed' : '{0} files changed', extra.files) +
          ' · +' +
          extra.added +
          '  −' +
          extra.removed
      )
  }
  const path = new v.MarkdownString('', true)
  path.appendMarkdown('$(file-code) ').appendText(item.path + ' · L' + item.line)
  const blocks = [heading, description, path]
  if (extra.excerpt) {
    const fence = '\x60'.repeat(
      Math.max(3, ...[...extra.excerpt.matchAll(/\x60+/g)].map((m) => m[0].length + 1))
    )
    path.appendMarkdown('\n\n' + fence + 'diff\n' + extra.excerpt + '\n' + fence)
  }
  const actions = new v.MarkdownString('', true)
  const links: [LineAction, string, string][] = [
    ['graph', 'git-commit', translate(locale, 'Show in commit graph')],
    ['diff', 'diff', translate(locale, 'Open commit diff')],
    ['copy', 'copy', translate(locale, 'Copy commit SHA')],
    ['history', 'history', translate(locale, 'Show file history')],
  ]
  actions.appendMarkdown(
    links
      .map(
        ([action, icon, text]) =>
          '[$(' +
          icon +
          ') ' +
          text +
          '](command:gitStave.lineAction?' +
          encodeURIComponent(JSON.stringify([key, action])) +
          ')'
      )
      .join('  ·  ')
  )
  actions.isTrusted = { enabledCommands: ['gitStave.lineAction'] }
  return [...blocks, actions]
}
