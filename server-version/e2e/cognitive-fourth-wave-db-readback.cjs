// From server-version/backend with the synthetic database and encryption environment:
// node --import tsx ../e2e/cognitive-fourth-wave-db-readback.cjs FIXTURE_DIRECTORY [TASK ...]
const { readBackCognitiveTasks, disconnect } = require('./helpers/cognitive-db-readback.cjs')
const tasks = require('./cognitive-fourth-wave/tasks.cjs')
readBackCognitiveTasks(tasks).catch(error => { console.error(error); process.exitCode = 1 }).finally(disconnect)
