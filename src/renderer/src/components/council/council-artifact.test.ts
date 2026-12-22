import { expect, it } from 'vitest'
import { councilPreviewDocument } from './council-artifact'

it('only previews complete standalone fences outside quoted source examples', () => {
  expect(councilPreviewDocument('```html\n<div>fragment</div>\n```')).toBeNull()
  expect(councilPreviewDocument('```html\n<script>alert(1)</script>')).toBeNull()
  expect(councilPreviewDocument('````md\n```html\n<body>example</body>\n```\n````')).toBeNull()
  expect(councilPreviewDocument('```svg\n<svg><path/>\n```')).toBeNull()
  const doc = councilPreviewDocument('Intro\r\n```SVG\r\n<svg><path/></svg>\r\n```\r\nEnd')
  expect(doc).toMatch(/<svg><path\/><\/svg>$/)
  expect(doc).not.toContain('Intro')
})

it('applies a restrictive policy ahead of any executable page content', () => {
  const doc = councilPreviewDocument('```html\n<canvas></canvas><script>draw()</script>\n```')
  expect(doc).toMatch(
    /^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'/
  )
  expect(doc).toContain("base-uri 'none'; form-action 'none'")
  expect(doc).toContain('<script>draw()</script>')
})
