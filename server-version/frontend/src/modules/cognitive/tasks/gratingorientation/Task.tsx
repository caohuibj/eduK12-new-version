import React from 'react'
import type { CognitiveTaskProps } from '../../core/runner.types'
import { FieldTask } from '../shared/field-observation/FieldTask'
export const Task = (props: CognitiveTaskProps) => <FieldTask {...props} kind="gratingorientation" />
