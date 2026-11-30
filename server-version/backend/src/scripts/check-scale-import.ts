import {resolve} from 'node:path'
import {checkDeclaredScaleImport} from '../modules/scale/declarative/check'

try {
  const args = process.argv.slice(2)
  const chinese = args[0] === '--chinese'
  if (chinese) args.shift()
  if (args.length !== 4) throw new Error('Usage: npm run scale:check-import -- [--chinese] <toolKey> <C> <P> <R>')
  const [key, content, parameters, report] = args
  const root = resolve(__dirname, '../modules/scale/instruments')
  console.log(JSON.stringify(checkDeclaredScaleImport(root, key, content, parameters, report, {chinese}), null, 2))
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
