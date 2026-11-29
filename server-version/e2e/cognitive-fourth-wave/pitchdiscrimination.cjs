'use strict'
const { runAudio } = require('./hearing-audio.cjs')
module.exports = { run: (page) => runAudio(page, true), envelopes: 12 }
