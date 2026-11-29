import React from 'react'
import type { CognitiveTaskProps } from '../../../core/runner.types'
import { ObservedTask } from './ObservedTask'
import { WorkRound, type WorkRecord } from './WorkRound'
import { workBank, workMaterial, promptOrder, type WorkKey } from './work-bank'
export function SchoolWorkTask({ kind, ...p }: CognitiveTaskProps & { kind: WorkKey }) {
  const bank = workBank[kind]
  return (
    <ObservedTask<WorkRecord>
      {...p}
      kind={kind}
      material={workMaterial(kind)}
      title={bank.title}
      intro={bank.instruction}
      example={bank.practice}
      practiceTip="核对两份独立评分的维度和原作答。正式材料另外分配，练习不计入报告。"
      itemOrder={(seed) => promptOrder(kind, seed)}
      renderRound={(item, practice, done) => (
        <WorkRound
          kind={kind}
          item={item}
          practice={practice}
          onDone={(row) => done(row, row.status === 'rated')}
        />
      )}
    />
  )
}
