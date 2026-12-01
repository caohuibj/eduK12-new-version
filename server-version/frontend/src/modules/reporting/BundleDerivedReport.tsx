import type {DerivedBundleView} from '../../../../backend/src/modules/assessment-bundle/onboarding/derived-report'
import {ReportRangeTrack,ReportSection} from './ReportPrimitives'
import {ProductButton} from '../../components/product-ui'

export type {DerivedBundleView}
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
const record=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=128&&v.every(x=>typeof x==='string')
/** Transport shape only. Numbers, themes and maxima are never derived here. */
export function isDerivedBundleView(value:unknown):value is DerivedBundleView{
 if(!record(value)||value.schemaVersion!=='bundle-derived-view-v1')return false
 const {rows,maxSets,theme,conclusions,blocks,notices}=value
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
  &&(notices===undefined||strings(notices)&&notices.length<=12)
}
const number=(value:number)=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:3}).format(value)
const units={sum:'合计分',mean:'每题平均分',count:'数量',ratio:'比例',position:'在量表上的位置',score:'作答分数'}
const states={missing:'暂无结果',invalid:'结果无效',not_applicable:'本次不适用',redacted:'当前未开放'}
const themes:Record<string,string>={MIXED:'本次有多条组合提示，保留多种解释。',BOUNDARY:'本次未形成单一组合提示，请结合各项结果阅读。',UNCLASSIFIED:'本次未形成单一组合提示。',INSUFFICIENT:'组合所需结果不完整，获准的独立结果仍可查看。',INVALID:'部分组合输入无效，获准的独立结果仍可查看。',NOT_APPLICABLE:'本次组合解释不适用。',WITHHELD:'当前未开放组合解释，获准的独立结果仍可查看。'}

type RelativeRow = DerivedBundleView['rows'][number] & {value:number}
const isRelativePosition = (row: DerivedBundleView['rows'][number]): row is RelativeRow =>
 row.unit==='position'&&row.state==='present'&&row.value!==null&&row.value>=0&&row.value<=1
function RelativePositions({rows}:{rows:RelativeRow[]}){
 return <figure className="rounded-xl border border-sky-100 bg-sky-50/60 p-4 dark:border-slate-700 dark:bg-slate-900/40">
  <figcaption className="mb-3 text-sm">每条线展示一项回答在其量表上的位置。</figcaption>
  <ul className="space-y-3">{rows.map(row=><li key={row.rowKey} className="text-sm">
   <span>{row.label}</span>
   <svg className="mt-1 h-2 w-full text-sky-600 dark:text-sky-400" viewBox="0 0 100 8" preserveAspectRatio="none"
    role="img" aria-label={row.label+'，从量表最低到最高，本次位置 '+number(row.value * 100)+'%'}>
    <rect width="100" height="8" fill="currentColor" opacity="0.15" />
    <rect width={row.value * 100} height="8" fill="currentColor" />
   </svg>
  </li>)}</ul>
 </figure>
}

/** The same authorized frozen view is used by all report readers. */
export function BundleDerivedReport({view}:{view:DerivedBundleView}){
 if(!isDerivedBundleView(view))return <p role="alert">报告结构不受支持，请重新读取。</p>
 return <div className="space-y-5" aria-label="本次组合结果">
  {view.theme&&themes[view.theme.state]&&<p role="status">{themes[view.theme.state]}</p>}
  {view.blocks.map(block=>{
   const rows=view.rows.filter(r=>block.rowKeys.includes(r.rowKey))
   const positions=block.kind==='conclusions'?rows.filter(isRelativePosition):[]
   const chartRows=positions.length>=2?positions:[]
   const remaining=chartRows.length?rows.filter(row=>!isRelativePosition(row)):rows
   const conclusions=view.conclusions.filter(c=>block.ruleIds.includes(c.ruleId))
   const maxima=view.maxSets.filter(s=>block.maxSetKeys.includes(s.key))
   return <ReportSection key={block.blockId} title={block.title}>
    {conclusions.length>0&&<ul className="mb-4 grid gap-3 sm:grid-cols-2">{conclusions.map(c=><li key={c.ruleId} className="rounded-xl border border-sky-100 bg-sky-50/60 p-4 leading-relaxed dark:border-slate-700 dark:bg-slate-900/40">{c.text}</li>)}</ul>}
    {chartRows.length>0&&<RelativePositions rows={chartRows}/>}
    {remaining.length>0&&<div className="grid gap-4 md:grid-cols-2">{remaining.map(row=>{
     const value=row.state==='present'?row.value:null
     const status=row.state==='present'?(row.quality==='limited'?'仅供有限参考':units[row.unit]):states[row.state]
     return <div key={row.rowKey}>
      <ReportRangeTrack label={row.label} value={value} range={row.range}
       formattedValue={value===null?status:number(value)} status={status}/>
      <p className="text-sm text-gray-600 dark:text-gray-300">{units[row.unit]}{row.itemCount!==null?` · ${row.itemCount} 道题`:''}{row.denominator!==null?` · 计入计算的数量 ${number(row.denominator)}`:''}</p>
      {row.timeframe&&<p className="text-sm text-gray-600 dark:text-gray-300">时间范围：{row.timeframe}</p>}
     </div>
    })}</div>}
    {maxima.map(set=>{
     const labels=set.maxKeys?.map(key=>view.rows.find(r=>r.unit!=='position'&&r.evidenceKeys.length===1&&r.evidenceKeys[0]===key)?.label)
     return <p key={set.key} className="mt-3">{set.state==='present'&&labels?.length&&labels.every(Boolean)
      ?`这次最突出的方向是${labels.join('、')}。并列的方向会一起列出，接近的分数无需分出高下。`
      :set.state==='present'?'暂时无法显示最突出的方向。':`最突出的方向 · ${states[set.state]}`}</p>
    })}
   </ReportSection>
  })}
  {Boolean(view.notices?.length)&&<ReportSection title="适用范围与来源"><ul className="list-disc space-y-2 pl-5">
   {view.notices?.map(notice=><li key={notice}>{notice}</li>)}
  </ul></ReportSection>}
  <div data-report-screen-only><ProductButton onClick={()=>window.print()}>打印或保存 PDF</ProductButton></div>
 </div>
}
