import type { RemotePaneInfo } from '../../../shared/remote'
import type { ShellProfile } from '../../../shared/types'

/** Un panel tal como lo ve el renderer. */
export interface PaneState {
  /** El id que devolvió el main al abrir el pty. */
  id: string
  profileId: string
  /** Etiqueta del perfil ("PowerShell 7"), fija. */
  profileLabel: string
  cwd: string
  branch: string | null
  pid: number
  /** Su acento, de por vida: el mismo que recibió el prompt en `NTX_ACCENT`. */
  accent: string
  /** Está corriendo su animación de salida: sigue en el DOM pero ya se va. */
  closing: boolean
  /** Un comando largo terminó acá mientras nadie miraba: la tab late con su
   *  acento hasta que el panel reciba foco. */
  notify: boolean
  /** Desde cuándo corre el comando actual (timestamp), o null en reposo. Se
   *  enciende recién pasado el umbral de App: para esta marca los comandos
   *  instantáneos no existen, así cada Enter no hace parpadear la tab. */
  busySince: number | null
  /** Sólo si la shell corre en otra máquina: cuál, su home y si hoy se la
   *  alcanza. Opcional porque NTX Mobile arma estos mismos paneles sin él. */
  remote?: RemotePaneInfo
}

/** Cuántas shells entran en el grid. Tres, una por color de acento (cian,
 *  magenta, amarillo) sin que ninguno se repita; antes eran cuatro y la cuarta
 *  no se usaba (decisión de Fran, 17 oct 2026). */
export const MAX_PANES = 3

/** El PowerShell 7 de otra máquina que abre Ctrl+Shift+M. Si el panel activo
 *  ya es de otra máquina, de ésa: con dos emparejadas, seguís en la que estás.
 *  Si no, la primera emparejada. Los perfiles remotos siguen en la lista con la
 *  máquina apagada (salen de remote.json), así que el panel nace igual y
 *  arranca cuando ella aparece, como los de una escena guardada. */
export function otherMachinePwsh(
  profiles: ShellProfile[],
  focusedProfileId?: string
): ShellProfile | undefined {
  const peerOf = (id: string | undefined): string | undefined =>
    id?.startsWith('@') ? id.split('/')[0] : undefined
  const remotes = profiles.filter((profile) => profile.host && profile.kind === 'pwsh')
  const focusedPeer = peerOf(focusedProfileId)
  return remotes.find((profile) => focusedPeer && peerOf(profile.id) === focusedPeer) ?? remotes[0]
}

/** La shell de ESTA máquina que abre Ctrl+Shift+T, la contracara de
 *  otherMachinePwsh. Desde un panel local, la misma que ése; desde uno de otra
 *  máquina, la de acá del mismo tipo (el pwsh de la UCK1 abre el pwsh de la
 *  UCX). Sin equivalente, '': el main abre su perfil por defecto, y el main
 *  sólo conoce los de acá. */
export function thisMachineShell(profiles: ShellProfile[], focusedProfileId?: string): string {
  const focused = profiles.find((profile) => profile.id === focusedProfileId)
  if (!focused) return ''
  if (!focused.host) return focused.id
  return profiles.find((profile) => !profile.host && profile.kind === focused.kind)?.id ?? ''
}

/** El home del usuario, para poder acortar rutas contra él. */
let homeDir = ''

export function setHomeDir(dir: string): void {
  homeDir = dir.replace(/[\\/]+$/, '')
}

/**
 * Ruta corta y legible: el home se colapsa a `~` y, si sigue siendo larga, se
 * deja el último tramo. La status bar tiene 26px de alto y compite con el resto
 * del chrome, así que la ruta completa no entra.
 */
export function shortPath(fullPath: string, maxSegments = 3, home = homeDir): string {
  if (!fullPath) return ''

  // Una ruta Linux (WSL fuera de /mnt) se queda con sus barras, y sin el home
  // de Windows: no tienen nada que ver.
  if (fullPath.startsWith('/')) {
    const segments = fullPath.split('/').filter(Boolean)
    if (segments.length <= maxSegments) return fullPath
    return `…/${segments.slice(-maxSegments).join('/')}`
  }

  let path = fullPath.replace(/\//g, '\\')
  const base = home.replace(/[\\/]+$/, '')
  // Con la barra puesta: C:\Users\francisco2 no es ~2.
  if (base && `${path}\\`.toLowerCase().startsWith(`${base}\\`.toLowerCase())) {
    path = `~${path.slice(base.length)}`
  }

  const segments = path.split('\\').filter(Boolean)
  if (segments.length <= maxSegments) return path

  return `…\\${segments.slice(-maxSegments).join('\\')}`
}

/** El home contra el que se acortan las rutas de un panel: el de SU máquina.
 *  Una ruta de la UCK1 acortada contra el home de la UCX diría cualquier cosa. */
export function paneHome(pane: PaneState): string {
  return pane.remote ? pane.remote.home : homeDir
}

/** "UCK1 · " delante de lo que sea de otra máquina; nada para las de acá. */
function hostPrefix(pane: PaneState): string {
  return pane.remote ? `${pane.remote.host} · ` : ''
}

/** El título del panel: el perfil, y dónde está parado. La máquina no va acá:
 *  en la cabecera del panel tiene su propio chip, que además dice si está. */
export function paneTitle(pane: PaneState): string {
  const where = shortPath(pane.cwd, 2, paneHome(pane))
  return where ? `${pane.profileLabel} — ${where}` : pane.profileLabel
}

/** La etiqueta corta de la tab: sólo el directorio, que es lo que cambia. */
export function paneTabLabel(pane: PaneState): string {
  const shell = pane.profileLabel.split(' ')[0]
  // shortPath ya colapsa el home a `~`; sin esto la tab del home diría el nombre
  // de usuario, que no le sirve a nadie.
  const where = shortPath(pane.cwd, 1, paneHome(pane))
  return where
    ? `${hostPrefix(pane)}${shell} · ${where.replace(/^…[\\/]/, '')}`
    : `${hostPrefix(pane)}${pane.profileLabel}`
}

/**
 * La ruta de un archivo soltado sobre un panel, dicha en el idioma de ESA
 * shell. Una ruta de Windows pegada cruda sirve en PowerShell y cmd, pero
 * adentro de WSL no significa nada y en bash los backslashes son escapes: acá
 * se traduce y se cita, para que lo que cae al prompt sea usable tal cual.
 *
 * - pwsh / powershell: tal cual, entre comillas simples si hace falta (la
 *   simple interna se duplica, que es el escape de PowerShell).
 * - cmd: tal cual, entre comillas dobles si hace falta (cmd no entiende otras).
 * - gitbash: backslashes a barras — `C:/foo` lo entiende sin drama y no hay
 *   escape que pelear. Comillas simples si hace falta.
 * - wsl: `C:\foo` se vuelve `/mnt/c/foo`, y un UNC de WSL (`\\wsl$\...` o
 *   `\\wsl.localhost\...`) vuelve a ser la ruta Linux que siempre fue.
 *
 * Sin comillas cuando no hacen falta: la ruta limpia se lee mejor y se edita
 * mejor. El criterio es un set de caracteres inocuos, no una lista de malos.
 */
export function pathForShell(fullPath: string, profileId: string): string {
  const posixQuote = (path: string): string =>
    /^[\w\-./:~+]+$/.test(path) ? path : `'${path.replace(/'/g, "'\\''")}'`

  if (profileId === 'wsl') {
    const share = /^\\\\wsl(?:\.localhost|\$)\\[^\\]+(.*)$/.exec(fullPath)
    const drive = /^([A-Za-z]):[\\/](.*)$/.exec(fullPath)
    const path = share
      ? share[1]!.replace(/\\/g, '/') || '/'
      : drive
        ? `/mnt/${drive[1]!.toLowerCase()}/${drive[2]!.replace(/\\/g, '/')}`
        : fullPath.replace(/\\/g, '/')
    return posixQuote(path)
  }
  if (profileId === 'gitbash') return posixQuote(fullPath.replace(/\\/g, '/'))
  if (profileId === 'cmd') return /^[\w\-.:\\]+$/.test(fullPath) ? fullPath : `"${fullPath}"`
  return /^[\w\-.:\\]+$/.test(fullPath) ? fullPath : `'${fullPath.replace(/'/g, "''")}'`
}

/** "6s", "1m 14s", "1h 03m" — para el cuerpo de una notificación. */
export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000)
  if (total < 60) return `${total}s`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes}m ${String(total % 60).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}
