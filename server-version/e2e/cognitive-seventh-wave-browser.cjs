const { runCognitiveBrowser } = require('./helpers/cognitive-final-browser.cjs')
runCognitiveBrowser(require('./cognitive-seventh-wave/tasks.cjs')).catch((error) => {
  console.error(error)
  process.exitCode = 1
})
