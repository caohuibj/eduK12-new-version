'use strict'
const { runAudio } = require('./hearing-audio.cjs')
module.exports = { run: (page) => runAudio(page, false), envelopes: 24 }
