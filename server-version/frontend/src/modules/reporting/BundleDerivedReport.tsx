import type {DerivedBundleView} from '../../../../backend/src/modules/assessment-bundle/onboarding/derived-report'
import {ReportRangeTrack,ReportSection} from './ReportPrimitives'

export type {DerivedBundleView}
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
const record=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=128&&v.every(x=>typeof x==='string')
/** Transport shape only. Numbers, themes and maxima are never derived here. */
export function isDerivedBundleView(value:unknown):value is DerivedBundleView{
 if(!record(value)||value.schemaVersion!=='bundle-derived-view-v1')return false
 const {rows,maxSets,theme,conclusions,blocks}=value
 return Array.isArray(rows)&&rows.length<=128&&rows.every(r=>record(r)&&typeof r.rowKey==='string'&&typeof r.label==='string'
  &&['sum','mean','count','ratio','position','score'].includes(r.unit)&&finite(r.order)&&strings(r.evidenceKeys)
  &&['present','missing','invalid','not_applicable','redacted'].includes(r.state)
  &&(r.state==='present'?finite(r.value):r.value===null)&&(r.denominator===null||finite(r.denominator))
  &&(r.itemCount===null||finite(r.itemCount))&&(r.timeframe===null||typeof r.timeframe==='string')
  &&(r.range===null||record(r.range)&&finite(r.range.min)&&finite(r.range.max)&&r.range.min<r.range.max)
  &&(r.quality===undefined||['interpretable','limited','invalid','unavailable'].includes(r.quality)))
  &&Array.isArray(maxSets)&&maxSets.length<=32&&maxSets.every(s=>record(s)&&typeof s.key==='string'
   &&['present','missing','invalid','not_applicable','redacted'].includes(s.state)
   &&(s.state==='present'?finite(s.maximum)&&strings(s.maxKeys)&&strings(s.orderedKeys):s.maximum===null&&s.maxKeys===null&&s.orderedKeys===null))
  &&(theme===null||record(theme)&&['MATCHED','MIXED','BOUNDARY','UNCLASSIFIED','INSUFFICIENT','INVALID','NOT_APPLICABLE','WITHHELD'].includes(theme.state)
   &&(theme.profileId===null||typeof theme.profileId==='string')&&strings(theme.axisKeys)&&theme.margin===null)
  &&Array.isArray(conclusions)&&conclusions.length<=64&&conclusions.every(c=>record(c)&&typeof c.ruleId==='string'&&typeof c.text==='string'
   &&typeof c.ruleVersion==='string'&&typeof c.kind==='string'&&strings(c.evidenceKeys)&&strings(c.supportRefs))
  &&Array.isArray(blocks)&&blocks.length<=128&&blocks.every(b=>record(b)&&typeof b.blockId==='string'&&typeof b.title==='string'
   &&['evidence','conclusions','limitations'].includes(b.kind)&&strings(b.rowKeys)&&strings(b.maxSetKeys)&&strings(b.ruleIds))
}
const number=(value:number)=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:3}).format(value)
const units={sum:'合计分',mean:'题均分',count:'计数',ratio:'比例',position:'量尺位置',score:'原分'}
const states={missing:'暂无结果',invalid:'结果无效',not_applicable:'本次不适用',redacted:'当前未开放'}
const themes:Record<string,string>={MIXED:'本次有多条组合提示，保留多种解释。',BOUNDARY:'本次未形成单一组合提示，请结合各项结果阅读。',UNCLASSIFIED:'本次未形成单一组合提示。',INSUFFICIENT:'组合所需结果不完整，获准的独立结果仍可查看。',INVALID:'部分组合输入无效，获准的独立结果仍可查看。',NOT_APPLICABLE:'本次组合解释不适用。',WITHHELD:'当前未开放组合解释，获准的独立结果仍可查看。'}

/** Lightweight print-friendly SVG bar overview of present bounded metrics.
 * Purely mirrors already-projected server numbers; never computes totals or ranks. */
function DerivedOverviewChart({rows}:{rows:DerivedBundleView['rows']}){
 const items=rows.filter(r=>r.state==='present'&&r.value!==null&&r.range!==null&&r.unit!=='position').slice(0,8)
 if(items.length<2)return null
 const rowHeight=28,labelWidth=156,barMax=180,height=items.length*rowHeight+12
 return <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-700/70 dark:bg-slate-800/40" data-derived-overview-chart>
  <p className="mb-2 text-xs font-medium tracking-wide text-slate-600 dark:text-slate-300">多维结果速览图（各维度保持原量尺，仅直观对照相对位置，不做总分加总）</p>
  <svg aria-hidden="true" viewBox={`0 0 ${labelWidth+barMax+56} ${height}`} className="w-full max-w-2xl overflow-visible">
   {items.map((item,index)=>{
    const range=item.range!,ratio=Math.max(0,Math.min(1,(item.value!-range.min)/(range.max-range.min)))
    const y=index*rowHeight+6,barW=Math.max(4,Math.round(ratio*barMax))
    const shortLabel=item.label.length>11?item.label.slice(0,10)+'…':item.label
    return <g key={item.rowKey} transform={`translate(0,${y})`}>
     <text x={0} y={14} fontSize={12} fill="currentColor" className="text-slate-700 dark:text-slate-200">{shortLabel}</text>
     <rect x={labelWidth} y={4} width={barMax} height={12} rx={6} fill="#e2e8f0" />
     <rect x={labelWidth} y={4} width={barW} height={12} rx={6} fill="#0f766e" />
     <text x={labelWidth+barMax+8} y={14} fontSize={12} fontWeight={600} fill="currentColor" className="text-slate-800 dark:text-slate-100">{number(item.value!)}</text>
    </g>
   })}
  </svg>
 </div>
}

/** The same authorized frozen view is used by all report readers. */
export function BundleDerivedReport({view}:{view:DerivedBundleView}){
 if(!isDerivedBundleView(view))return <p role="alert">报告结构不受支持，请重新读取。</p>
 return <div className="space-y-5" aria-label="本次组合结果">
  {view.theme&&themes[view.theme.state]&&<p role="status" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-200">{themes[view.theme.state]}</p>}
  <DerivedOverviewChart rows={view.rows}/>
  {view.blocks.map(block=>{
   const rows=view.rows.filter(r=>block.rowKeys.includes(r.rowKey))
   const conclusions=view.conclusions.filter(c=>block.ruleIds.includes(c.ruleId))
   const maxima=view.maxSets.filter(s=>block.maxSetKeys.includes(s.key))
   const cardTone=block.kind==='limitations'
    ?'border-amber-200/80 bg-amber-50/50 text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/20 dark:text-amber-200'
    :'border-teal-200/80 bg-teal-50/50 text-slate-800 dark:border-teal-800/50 dark:bg-teal-950/20 dark:text-slate-100'
   return <ReportSection key={block.blockId} title={block.title}>
    {rows.length>0&&<div className="grid gap-4 md:grid-cols-2">{rows.map(row=>{
     const value=row.state==='present'?row.value:null
     const status=row.state==='present'?(row.quality==='limited'?'仅供有限参考':units[row.unit]):states[row.state]
     return <div key={row.rowKey} className="rounded-xl border border-slate-200/70 bg-white/80 p-3.5 dark:border-slate-700/60 dark:bg-slate-900/40">
      <ReportRangeTrack label={row.label} value={value} range={row.range}
       formattedValue={value===null?status:number(value)} status={status}/>
      <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">{units[row.unit]}{row.itemCount!==null?` · 题数：${row.itemCount}`:''}{row.denominator!==null?` · 有效分母：${number(row.denominator)}`:''}</p>
      {row.timeframe&&<p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">时间范围：{row.timeframe}</p>}
     </div>
    })}</div>}
    {maxima.map(set=>{
     const labels=set.maxKeys?.map(key=>view.rows.find(r=>r.unit!=='position'&&r.evidenceKeys.length===1&&r.evidenceKeys[0]===key)?.label)
     return <p key={set.key} className="mt-3 rounded-lg bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700 dark:bg-slate-800/50 dark:text-slate-200">{set.state==='present'&&labels?.length&&labels.every(Boolean)
      ?`本次最高方向：${labels.join('、')}。同样高的方向全部保留；小分差不表示显著差异。`
      :set.state==='present'?'最高方向名称暂不可展示。':`最高方向：${states[set.state]}`}</p>
    })}
    {conclusions.length>0&&<ul className="mt-3 space-y-2.5">{conclusions.map(c=><li key={c.ruleId} className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${cardTone}`}>{c.text}</li>)}</ul>}
   </ReportSection>
  })}
 </div>
}
