// node e2e/cognitive-fourth-wave-browser.cjs BASE_URL STUDENT_STORAGE_STATE TASK ASSIGNMENT_ID TEACHER_STORAGE_STATE
const { runCognitiveBrowser } = require('./helpers/cognitive-final-browser.cjs')
const tasks = require('./cognitive-fourth-wave/tasks.cjs')
runCognitiveBrowser(tasks).catch(error => { console.error(error); process.exitCode = 1 })
