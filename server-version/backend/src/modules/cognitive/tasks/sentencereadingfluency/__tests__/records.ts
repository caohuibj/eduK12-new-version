import { readingOrder, type ReadingConfig, type ReadingBlock, type ReadingRow } from '../protocol'

/** Synthetic observations for the timed block; decimal clocks deliberately remain raw. */
export function readingBlockFixture(config: ReadingConfig,seed: string): ReadingBlock {
  const items=readingOrder(config.gradeBand,seed)
  const rows:ReadingRow[]=[
    {itemId:items[0].id,onsetMs:0,action:'judgment',choice:items[0].truth,actionMs:10000},
    {itemId:items[1].id,onsetMs:10010,action:'judgment',choice:!items[1].truth,actionMs:20000},
    {itemId:items[2].id,onsetMs:20030,action:'skip',choice:null,actionMs:32000},
    {itemId:items[3].id,onsetMs:32020,action:'unfinished',choice:null,actionMs:null},
  ]
  return {phase:'test',gradeBand:config.gradeBand,bankVersion:config.bankVersion,startedAtPerfMs:1000,endedAtPerfMs:1000+config.windowMs+15,
    responseDurationMs:config.windowMs,endReason:'deadline',interrupted:false,rows}
}
