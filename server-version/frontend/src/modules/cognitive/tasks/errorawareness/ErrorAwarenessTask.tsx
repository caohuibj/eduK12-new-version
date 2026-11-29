import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { ErrorMonitoringTask } from '../shared/ErrorMonitoringTask'
export function ErrorAwarenessTask(props: CognitiveTaskProps) {
  return <ErrorMonitoringTask {...props} kind="errorawareness" />
}
