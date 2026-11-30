// Run against a fresh synthetic experience assignment and an isolated application.
// node e2e/cognitive-third-wave-browser.cjs BASE_URL STUDENT_STORAGE_STATE TASK ASSIGNMENT_ID TEACHER_STORAGE_STATE
const { runCognitiveBrowser } = require('./helpers/cognitive-final-browser.cjs')
const tasks = require('./cognitive-third-wave/tasks.cjs')
runCognitiveBrowser(tasks).catch(error => { console.error(error); process.exitCode = 1 })
