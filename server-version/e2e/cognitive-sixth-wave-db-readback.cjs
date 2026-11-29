const { readBackCognitiveTasks, disconnect } = require('./helpers/cognitive-db-readback.cjs')
readBackCognitiveTasks(require('./cognitive-sixth-wave/tasks.cjs'))
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(disconnect)
