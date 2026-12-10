/**
 * Renders our own policy documents: headings, paragraphs, lists, tables, bold,
 * code and links. Not a general Markdown parser.
 */
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

const ROUTES: Record<string, string> = {
  'TERMS.md': '/terms',
  'PRIVACY.md': '/privacy',
  'ACCEPTABLE_USE.md': '/acceptable-use',
  'LEGAL.md': '/legal',
}

function link(label: string, href: string, key: number): ReactNode {
  const name = href.replace(/^\.\//, '')
  if (ROUTES[name]) return <Link key={key} to={ROUTES[name]}>{label}</Link>
  if (href.startsWith('./')) return <a key={key} href={`/docs/${name}`}>{label}</a>
  return <a key={key} href={/^(https?:\/\/|\/)/.test(href) ? href : '#'}>{label}</a>
}

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
    const found = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)
    return found ? link(found[1]!, found[2]!, i) : <Fragment key={i}>{part}</Fragment>
  })
}

function cells(row: string): string[] {
  return row.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim())
}

function block(chunk: string, key: number): ReactNode {
  const lines = chunk.split('\n')
  const heading = /^(#{1,3})\s+(.*)$/.exec(lines[0]!)
  if (heading) {
    const Tag = `h${heading[1]!.length}` as 'h1' | 'h2' | 'h3'
    const rest = lines.slice(1).join('\n')
    return (
      <Fragment key={key}>
        <Tag>{inline(heading[2]!)}</Tag>
        {rest && block(rest, 0)}
      </Fragment>
    )
  }
  if (lines.every((line) => line.startsWith('|'))) {
    const [head, , ...body] = lines
    return (
      <table key={key}>
        <thead>
          <tr>{cells(head!).map((c, i) => <th key={i}>{inline(c)}</th>)}</tr>
        </thead>
        <tbody>
          {body.map((row, r) => (
            <tr key={r}>{cells(row).map((c, i) => <td key={i}>{inline(c)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    )
  }
  const list = /^(-|\d+\.)\s+/
  if (list.test(lines[0]!)) {
    const items = chunk.split(/\n(?=(?:-|\d+\.)\s)/)
    const Tag = lines[0]!.startsWith('-') ? 'ul' : 'ol'
    return (
      <Tag key={key}>
        {items.map((item, i) => <li key={i}>{inline(item.replace(list, ''))}</li>)}
      </Tag>
    )
  }
  return <p key={key}>{inline(chunk)}</p>
}

export function Markdown({ file }: { file: string }) {
  const [text, setText] = useState('')
  useEffect(() => {
    let live = true
    setText('')
    fetch(file)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
      .then((body) => live && setText(body))
      .catch(() => live && setText('Could not load this document.'))
    return () => {
      live = false
    }
  }, [file])
  return <div className="legal-prose">{text.trim().split(/\n{2,}/).map(block)}</div>
}
