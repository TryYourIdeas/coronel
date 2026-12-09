import type { ReportReference } from './types'

export type DiffLineType = 'same' | 'added' | 'removed'

export interface DiffLine {
  type: DiffLineType
  text: string
}

function splitLines(value: string): string[] {
  return value === '' ? [] : value.split('\n')
}

// Longest-common-subsequence line diff: shared lines stay in context while the
// gaps are reported as removed (before) and added (after).
export function diffLines(before: string, after: string): DiffLine[] {
  const a = splitLines(before)
  const b = splitLines(after)
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))

  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  const lines: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ type: 'same', text: a[i] })
      i++
      j++
    }
    else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'removed', text: a[i] })
      i++
    }
    else {
      lines.push({ type: 'added', text: b[j] })
      j++
    }
  }
  while (i < a.length) lines.push({ type: 'removed', text: a[i++] })
  while (j < b.length) lines.push({ type: 'added', text: b[j++] })
  return lines
}

function referenceKey(reference: ReportReference): string {
  return `${reference.resultId}\u0000${reference.questionId}\u0000${reference.text}`
}

export function diffReferences(
  before: ReportReference[],
  after: ReportReference[],
): { added: ReportReference[], removed: ReportReference[] } {
  const beforeKeys = new Set(before.map(referenceKey))
  const afterKeys = new Set(after.map(referenceKey))
  return {
    added: after.filter(reference => !beforeKeys.has(referenceKey(reference))),
    removed: before.filter(reference => !afterKeys.has(referenceKey(reference))),
  }
}

export function reportMarkdown(report: {
  title: string
  content?: string
  references?: ReportReference[]
}): string {
  const lines = [`# ${report.title}`, '', report.content ?? '']
  const references = report.references ?? []
  if (references.length) {
    lines.push('', '## References', '')
    for (const reference of references) {
      lines.push(`- ${reference.text} (from question ${reference.questionId})`)
    }
  }
  return `${lines.join('\n').trimEnd()}\n`
}

function slug(value: string): string {
  const normalized = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return normalized || 'report'
}

export function exportFilename(projectName: string, reportTitle: string, version?: number): string {
  const suffix = version === undefined ? '' : `-v${version}`
  return `${slug(projectName)}-${slug(reportTitle)}${suffix}.md`
}