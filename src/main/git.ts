import { readFile, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

/**
 * La rama de una carpeta, leída del .git y sin lanzar `git`.
 *
 * El cwd llega en CADA prompt. Hasta la 1.13.0 se corría `git rev-parse` con un
 * cache, y sólo al cambiar de carpeta: un `git switch` parado en el mismo lugar
 * dejaba la rama vieja en la barra. Leer un archivo es barato y siempre da la
 * de ahora.
 */
export async function branchFor(cwd: string): Promise<string | null> {
  if (!cwd) return null
  try {
    // Una ruta de WSL (/home/fran) no existe para Windows: sin esto, subir por
    // ella terminaría mirando la raíz del disco de acá.
    await stat(cwd)
  } catch {
    return null
  }
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    const head = await readHead(join(dir, '.git'))
    if (head !== null) {
      const branch = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1]
      // Parado en un commit suelto, 'HEAD': lo mismo que dice git.
      return branch ?? 'HEAD'
    }
    if (dirname(dir) === dir) return null
  }
}

/** El HEAD de un .git, que es una carpeta o, en un worktree o un submódulo, un
 *  archivo que dice dónde está la carpeta. null si ahí no hay repo. */
async function readHead(dotGit: string): Promise<string | null> {
  try {
    let gitDir = dotGit
    if ((await stat(dotGit)).isFile()) {
      const target = /^gitdir: (.+)$/m.exec(await readFile(dotGit, 'utf8'))?.[1]
      if (!target) return null
      gitDir = resolve(dirname(dotGit), target.trim())
    }
    return (await readFile(join(gitDir, 'HEAD'), 'utf8')).trim()
  } catch {
    return null
  }
}
