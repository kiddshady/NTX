import type { Terminal } from '@xterm/xterm'

/**
 * Cambiar el ancho dejando la pantalla donde la deja ConPTY.
 *
 * Al ensanchar, los renglones partidos se vuelven a unir y ocupan menos filas.
 * xterm baja historial para llenar el lugar. ConPTY no tiene historial: deja
 * quieto lo de arriba, el cursor sube y abajo queda vacío. Después repinta SU
 * pantalla desde la primera fila, y pisaba justo las líneas que xterm había
 * bajado: con 60 renglones de 50 letras, pasar de 44 a 60 columnas borraba 15
 * del historial.
 *
 * Acá se calcula en qué fila queda el cursor para ConPTY y se corre la pantalla
 * de xterm hasta ahí, así el repintado cae sobre las mismas líneas.
 */

export interface ScreenRow {
  length: number
  wrapped: boolean
}

/** La fila del cursor después del cambio. `rows` va de la primera de la pantalla a la del cursor. */
export function conptyRow(rows: ScreenRow[], x: number, cols: number, newCols: number, newRows: number): number {
  const y = rows.length - 1
  let row = 0
  for (let start = 0; start <= y; ) {
    let end = start
    while (end < y && rows[end + 1].wrapped) end++
    if (end === y) {
      row += Math.floor(((y - start) * cols + x) / newCols)
      break
    }
    row += Math.max(1, Math.ceil(((end - start) * cols + rows[end].length) / newCols))
    start = end + 1
  }
  return Math.min(row, newRows - 1)
}

// Lo que se usa del búfer interno de xterm 6: la API pública no deja mover la pantalla.
interface Line {
  isWrapped: boolean
  getTrimmedLength(): number
}
interface CoreBuffer {
  _hasScrollback: boolean
  _cols: number
  x: number
  y: number
  ybase: number
  ydisp: number
  lines: { length: number; isFull: boolean; get(i: number): Line | undefined; push(line: Line): void; pop(): void }
  getNullCell(): unknown
  getBlankLine(attr: unknown): Line
  resize(cols: number, rows: number): void
}

/** Corre la pantalla hasta que el cursor quede en la fila `target`, sin sacarlo de su renglón. */
function moveScreen(buffer: CoreBuffer, target: number, newRows: number): void {
  const pinned = buffer.ydisp === buffer.ybase
  const by = Math.max(buffer.y - target, -buffer.ybase)
  if (!by) return
  let line = buffer.ybase + buffer.y
  for (let i = 0; i < by; i++) {
    // Con el historial lleno, cada fila nueva se lleva la más vieja.
    if (buffer.lines.isFull) line--
    buffer.lines.push(buffer.getBlankLine(buffer.getNullCell()))
  }
  for (let i = 0; i < -by; i++) {
    // Las filas vacías que sobran debajo del cursor; una con texto no se toca.
    const last = buffer.lines.get(buffer.lines.length - 1)
    if (buffer.lines.length - 1 <= line || last?.getTrimmedLength()) break
    buffer.lines.pop()
  }
  buffer.ybase = Math.max(0, buffer.lines.length - newRows)
  buffer.y = line - buffer.ybase
  buffer.ydisp = pinned ? buffer.ybase : Math.min(buffer.ydisp, buffer.ybase)
}

const patched = new WeakSet<object>()

/** Vale para todas las terminales: se cambia el prototipo, porque xterm rehace sus búferes al reiniciarse. */
export function followConpty(terminal: Terminal): void {
  const core = (terminal as unknown as { _core?: { _bufferService?: { buffers?: { normal?: CoreBuffer } } } })._core
  const normal = core?._bufferService?.buffers?.normal
  if (!normal) return
  const proto = Object.getPrototypeOf(normal) as CoreBuffer
  if (patched.has(proto)) return
  patched.add(proto)
  const resize = proto.resize
  proto.resize = function (this: CoreBuffer, newCols: number, newRows: number): void {
    // La pantalla alternativa no tiene historial ni renglones que unir.
    if (!this._hasScrollback || this._cols === newCols || !this.lines.length) {
      resize.call(this, newCols, newRows)
      return
    }
    const rows: ScreenRow[] = []
    for (let i = 0; i <= this.y; i++) {
      const line = this.lines.get(this.ybase + i)
      rows.push({ length: line?.getTrimmedLength() ?? 0, wrapped: Boolean(line?.isWrapped) })
    }
    const target = conptyRow(rows, this.x, this._cols, newCols, newRows)
    resize.call(this, newCols, newRows)
    moveScreen(this, target, newRows)
  }
}
