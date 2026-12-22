/**
 * En qué fila deja ConPTY el cursor al cambiar el ancho (src/renderer/src/term/conptyReflow.ts).
 * Si no coincide, el repintado de ConPTY borra líneas del historial.
 *
 *   npm test
 */
import { conptyRow, type ScreenRow } from '../src/renderer/src/term/conptyReflow'

let failures = 0
let checks = 0
function same(name: string, got: number, want: number): void {
  checks += 1
  if (got !== want) failures += 1
  console.log(`${got === want ? '  ok  ' : '  FAIL'} ${name}${got === want ? '' : ` — ${got} en vez de ${want}`}`)
}
/** `n` filas con el cursor al principio de la última. */
const screen = (n: number, make: (i: number) => ScreenRow): ScreenRow[] =>
  Array.from({ length: n }, (_, i) => (i === n - 1 ? { length: 0, wrapped: false } : make(i)))
const pairs = (i: number): ScreenRow => (i % 2 ? { length: 9, wrapped: true } : { length: 44, wrapped: false })
const plain = (length: number) => (): ScreenRow => ({ length, wrapped: false })

console.log('\nLa fila del cursor al cambiar el ancho')
same('renglones partidos que se unen: sube', conptyRow(screen(31, pairs), 0, 44, 60, 31), 15)
same('también si crece el alto', conptyRow(screen(31, pairs), 0, 44, 60, 40), 15)
same('nada que unir: no se mueve', conptyRow(screen(31, plain(5)), 0, 44, 60, 31), 30)
same('renglones que se parten: baja', conptyRow(screen(4, plain(40)), 0, 44, 26, 31), 6)
same('y se queda en la última fila', conptyRow(screen(31, plain(40)), 0, 44, 26, 31), 30)
same('un renglón justo del ancho ocupa una fila', conptyRow(screen(3, plain(22)), 0, 44, 22, 31), 2)
same('uno vacío también', conptyRow(screen(3, plain(0)), 0, 44, 22, 31), 2)
const typed: ScreenRow[] = [{ length: 44, wrapped: false }, { length: 6, wrapped: true }]
same('el cursor en un renglón que se une', conptyRow(typed, 6, 44, 60, 31), 0)
same('el cursor en un renglón que se parte más', conptyRow(typed, 6, 44, 20, 31), 2)

console.log(`\n${checks - failures}/${checks} bien`)
process.exit(failures ? 1 : 0)
