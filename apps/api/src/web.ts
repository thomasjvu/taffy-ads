/**
 * Public pages: the built console, plus the documents that name the network
 * (docs, OpenAPI, robots.txt, sitemap, llms.txt), filled in at request time.
 */
import fs from 'node:fs'
import path from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import type { Context, Env, Hono } from 'hono'
import { consoleConfig, fillTemplate, siteConfig } from './site.js'

const TEXT = 'text/plain; charset=utf-8'
const TEMPLATES: Record<string, string> = {
  '/robots.txt': TEXT,
  '/sitemap.xml': 'application/xml; charset=utf-8',
  '/llms.txt': TEXT,
  '/llms-full.txt': TEXT,
  '/.well-known/agent.json': 'application/json; charset=utf-8',
  '/og.svg': 'image/svg+xml',
}

const escapeMarkup = (value: string) =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const escapeJson = (value: string) => JSON.stringify(value).slice(1, -1)

function escapeFor(type: string) {
  if (type.startsWith('application/xml') || type.startsWith('image/svg')) return escapeMarkup
  if (type.startsWith('application/json')) return escapeJson
  return (value: string) => value
}

function send<E extends Env>(c: Context<E>, body: string, type: string) {
  return c.body(body, 200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=300' })
}

export function mountWeb<E extends Env>(
  app: Hono<E>,
  options: { root: string; appIds: () => string[] },
): void {
  const apiDir = path.join(options.root, 'apps/api')

  app.get('/api/site', (c) => c.json(consoleConfig(options.appIds())))

  for (const [route, type] of Object.entries(TEMPLATES)) {
    const file = path.join(apiDir, 'templates', path.basename(route))
    app.get(route, (c) =>
      send(c, fillTemplate(fs.readFileSync(file, 'utf8'), escapeFor(type)), type),
    )
  }

  app.get('/docs/:name{[A-Z0-9_]+\\.md}', (c) => {
    const file = path.join(options.root, 'docs', c.req.param('name') ?? '')
    if (!fs.existsSync(file)) return c.json({ error: 'not found' }, 404)
    return send(c, fillTemplate(fs.readFileSync(file, 'utf8')), 'text/markdown; charset=utf-8')
  })

  for (const route of ['/openapi.json', '/api/openapi.json']) {
    app.get(route, (c) => {
      const spec = JSON.parse(fs.readFileSync(path.join(apiDir, 'openapi.json'), 'utf8'))
      const site = siteConfig()
      spec.info = { ...spec.info, title: `${site.name} API`, contact: { name: site.name, url: site.url } }
      return send(c, JSON.stringify(spec), 'application/json; charset=utf-8')
    })
  }

  // In development Vite serves the console and proxies the routes above.
  const dist = path.join(options.root, 'apps/web/dist')
  if (!fs.existsSync(path.join(dist, 'index.html'))) return
  const page = <C extends E>(c: Context<C>) =>
    c.html(fillTemplate(fs.readFileSync(path.join(dist, 'index.html'), 'utf8'), escapeMarkup))
  app.get('/', page)
  app.get('/index.html', page)
  app.use('/*', serveStatic({ root: dist }))
  app.get('*', page)
}
