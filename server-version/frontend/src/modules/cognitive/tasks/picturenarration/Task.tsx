import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { SchoolWorkTask } from '../shared/school-performance/SchoolWorkTask'
export function Task(p: CognitiveTaskProps) {
  return <SchoolWorkTask {...p} kind="picturenarration" />
}
