import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Inject, Injectable } from '@nestjs/common'

import { ArtefactsService } from '../artefacts/artefacts.service.js'
import type { Actor } from '../auth/actor.js'
import { Slots } from '../common/slots.js'
import { badRequest, notFound, Problem, unavailable } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { MOST_TYPST_ATTEMPTS, MOST_TYPST_BYTES, MOST_TYPST_COMPILES, TYPST_TIMEOUT_MS } from '../constants.js'

export type Diagnostic = { line: number; column: number; message: string }
export type TypstPreview = { pages: string[]; diagnostics: Diagnostic[] }
export type TypstDocument = TypstPreview & { shownVersion: number | null }

type Compiled = { files: Buffer[]; diagnostics: Diagnostic[] }
type Format = 'svg' | 'pdf'

const FAILED = /^(?:.*?):(\d+):(\d+): error: (.*)$/gm

function diagnosticsOf(output: string): Diagnostic[] {
  const found = [...output.matchAll(FAILED)].map(([, line, column, message]) => ({
    line: Number(line),
    column: Number(column) + 1,
    message: message?.trim() ?? '',
  }))

  return found.length > 0 ? found : [{ line: 1, column: 1, message: output.trim().slice(0, 500) }]
}

@Injectable()
export class TypstService {
  private readonly slots = new Slots(MOST_TYPST_COMPILES)

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(ArtefactsService) private readonly artefacts: ArtefactsService,
  ) {}

  async preview(source: string): Promise<TypstPreview> {
    const { files, diagnostics } = await this.compile(Buffer.from(source), 'svg')

    return { pages: files.map((page) => page.toString('utf8')), diagnostics }
  }

  async document(actor: Actor, id: string, version: number): Promise<TypstDocument> {
    const { shownVersion, files, diagnostics } = await this.lastCompiled(actor, id, version, 'svg')

    return { shownVersion, pages: files.map((page) => page.toString('utf8')), diagnostics }
  }

  async pdf(actor: Actor, id: string, version: number): Promise<Buffer> {
    const { files } = await this.lastCompiled(actor, id, version, 'pdf')
    const [pdf] = files

    if (!pdf) {
      throw badRequest(
        'typst_never_compiled',
        'No version of this document compiles yet. Fix the source, then download the PDF.',
      )
    }

    return pdf
  }

  private async lastCompiled(
    actor: Actor,
    id: string,
    newest: number,
    format: Format,
  ): Promise<Compiled & { shownVersion: number | null }> {
    const artefact = await this.artefacts.get(actor, id)

    if (artefact.kind !== 'typst') {
      throw badRequest('not_typst', 'This is not a Typst document.')
    }

    const existing = new Set((await this.artefacts.versions(actor, id)).map((each) => each.version))

    if (!existing.has(newest)) {
      throw notFound('That version')
    }

    let diagnostics: Diagnostic[] = []

    for (let version = newest; version > Math.max(0, newest - MOST_TYPST_ATTEMPTS); version -= 1) {
      if (!existing.has(version)) {
        continue
      }

      const { body } = await this.artefacts.content(actor, id, version)
      const compiled = await this.compile(body, format)

      if (compiled.files.length > 0) {
        return { files: compiled.files, diagnostics, shownVersion: version }
      }

      diagnostics = version === newest ? compiled.diagnostics : diagnostics
    }

    return { files: [], diagnostics, shownVersion: null }
  }

  private async compile(source: Buffer, format: Format): Promise<Compiled> {
    if (source.length > MOST_TYPST_BYTES) {
      throw new Problem(413, 'source_too_large', 'The document is larger than 1 MB. Split it up.')
    }

    return this.slots.run(async () => {
      const scratch = join(this.config.dataDir, 'typst')
      await mkdir(scratch, { recursive: true })
      const directory = await mkdtemp(join(scratch, 'compile-'))

      try {
        await writeFile(join(directory, 'main.typ'), source)
        const failure = await this.typst(directory, format)

        return failure === undefined
          ? { files: await written(directory, format), diagnostics: [] }
          : { files: [], diagnostics: diagnosticsOf(failure) }
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    })
  }

  private typst(directory: string, format: Format): Promise<string | undefined> {
    const output = format === 'pdf' ? 'out.pdf' : 'out-{p}.svg'

    return new Promise((resolve, reject) => {
      const compiler = spawn(
        this.config.typstBinary,
        ['compile', '--diagnostic-format', 'short', '--root', '.', 'main.typ', output],
        {
          cwd: directory,
          stdio: ['ignore', 'ignore', 'pipe'],
          timeout: TYPST_TIMEOUT_MS,
          killSignal: 'SIGKILL',
          env: { PATH: process.env['PATH'] ?? '', HOME: directory },
        },
      )
      let errors = ''

      compiler.stderr.setEncoding('utf8')
      compiler.stderr.on('data', (text: string) => (errors = `${errors}${text}`.slice(0, 100_000)))
      compiler.on('error', () =>
        reject(unavailable('typst_unavailable', 'Typst is not installed on the server. Set TYPST_BINARY.')),
      )
      compiler.on('close', (code, signal) => {
        if (signal) {
          reject(
            new Problem(
              504,
              'typst_timeout',
              'The document took longer than 30 seconds to compile. Simplify it.',
            ),
          )
        } else {
          resolve(code === 0 ? undefined : errors)
        }
      })
    })
  }
}

async function written(directory: string, format: Format): Promise<Buffer[]> {
  if (format === 'pdf') {
    return [await readFile(join(directory, 'out.pdf'))]
  }

  const pages: Buffer[] = []

  for (;;) {
    const page = await readFile(join(directory, `out-${pages.length + 1}.svg`)).catch(() => undefined)

    if (!page) {
      return pages
    }

    pages.push(page)
  }
}
