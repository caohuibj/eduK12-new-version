export type Band = 'g1-2'|'g3-4'|'g5-6'
export type Profile = 'experience'|'standard'|'research'
export type Op = '+'|'−'|'×'|'÷'
export const gradeNames:Record<Band,string> = { 'g1-2':'小学一至二年级','g3-4':'小学三至四年级','g5-6':'小学五至六年级' }
export const gradeMin:Record<Band,number> = { 'g1-2':1,'g3-4':3,'g5-6':5 }
export const bankVersion = 'zh-exact-arithmetic-v1'
export const orderVersion = 'arithmetic-fnv-mulberry-balanced-v1'
export const itemLimit = 96
export const versionFor = (band:Band) => '1.0.0-' + band
export const timing = (profile:Profile) => ({profile, windowMs: profile==='experience' ? 60000 as const : 120000 as const})
export const makeConfig = (gradeBand:Band,profile:Profile) => ({
  gradeBand, minimumGrade:gradeMin[gradeBand], maximumGrade:gradeMin[gradeBand]+1, ...timing(profile),
  bankVersion, itemLimit:96 as const,totalTrials:1 as const,report:{reportVersion:'3.0.0' as const,referenceMode:'none' as const},
})
export type Config = ReturnType<typeof makeConfig>
export interface Item { id:string; a:number; op:Op; b:number }
export function answer(item:Item):number {
  switch(item.op) {
    case '+': return item.a + item.b
    case '−': return item.a - item.b
    case '×': return item.a * item.b
    case '÷': return item.a / item.b
  }
}
const item = (a:number,op:Op,b:number):Item => ({id:a+op+b,a,op,b})
export function practiceItems(band:Band):Item[] {
  return band==='g1-2' ? [item(3,'+',1),item(6,'−',1),item(7,'+',1)]
    : band==='g3-4' ? [item(11,'+',4),item(8,'×',1),item(9,'÷',1)]
    : [item(40,'+',2),item(12,'×',1),item(18,'÷',1)]
}
function rngFor(seed:string) {
  let state=2166136261
  for(let i=0;i<seed.length;i++) state=Math.imul(state^seed.charCodeAt(i),16777619)
  return () => {
    state=(state+0x6d2b79f5)|0
    let n=Math.imul(state^(state>>>15),state|1)
    n^=n+Math.imul(n^(n>>>7),61|n)
    return ((n^(n>>>14))>>>0)/4294967296
  }
}
function shuffle<T>(items:T[], next:()=>number):T[] {
  for(let i=items.length-1;i>0;i--) {
    const j=Math.floor(next()*(i+1))
    const other=items[j];items[j]=items[i];items[i]=other
  }
  return items
}
export function formalItems(band:Band,seed:string):Item[] {
  if(!Object.prototype.hasOwnProperty.call(gradeNames,band)||!seed||seed.length>256) throw Error('算术材料与冻结种子无效')
  const buckets:Record<Op,Item[]>={'+':[],'−':[],'×':[],'÷':[]}
  const low=band==='g1-2', middle=band==='g3-4'
  const aMin=low?2:middle?12:61, aMax=low?20:middle?58:138
  const bMin=low?2:middle?11:12, bMax=low?18:middle?39:49
  for(let a=aMin;a<=aMax;a++) for(let b=bMin;b<=bMax;b++) {
    if((low ? a<=b && a+b<=20 : a>=b)) buckets['+'].push(item(a,'+',b))
    if(a>=b) buckets['−'].push(item(a,'−',b))
  }
  if(!low) for(let a=middle?2:12;a<=(middle?9:34);a++) for(let b=2;b<=9;b++) {
    if(!middle || a>=b) buckets['×'].push(item(a,'×',b))
    buckets['÷'].push(item(a*b,'÷',b))
  }
  const ops:Op[]=low?['+','−']:['+','−','×','÷']
  const next=rngFor(orderVersion+'/'+band+'/'+seed)
  for(const op of ops) shuffle(buckets[op],next)
  const items:Item[]=[]
  for(let i=0;i<itemLimit/ops.length;i++) items.push(...shuffle(ops.map(op=>buckets[op][i]),next))
  return items
}
export type End = 'deadline'|'bank_exhausted'|'window_blur'|'visibility_lost'
export type Row = {itemId:string; onsetMs:number; action:'answer'|'skip'|'unfinished'; digits:string|null; actionMs:number|null; invalidInputs:number}
export type Block = {phase:'test'; gradeBand:Band; bankVersion:string; startedAtPerfMs:number; endedAtPerfMs:number; endReason:End; rows:Row[]}
export function normalizeAnswer(text:string):string|null {
  const normalized=text.trim().replace(/[０-９]/g,c=>String(c.charCodeAt(0)-0xff10))
  return /^[0-9]{1,3}$/.test(normalized)?normalized:null
}
