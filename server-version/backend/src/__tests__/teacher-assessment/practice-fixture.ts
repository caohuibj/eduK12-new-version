export const practiceSeeds = { schemaVersion:'1', scorePolicy:'EXCLUDE_ALL_PRACTICE_FROM_MAIN', items:[
  {practiceId:'single',type:'SINGLE_CHOICE',stem:'one',options:[{optionId:'a',text:'alpha'},{optionId:'b',text:'beta'}],key:'a',feedback:'done'},
  {practiceId:'conf',type:'CONFIDENCE',stem:'confidence',options:[25,50,75,95],feedback:'done'},
  {practiceId:'text',type:'FREE_TEXT',stem:'write',maxLength:12,feedback:'done'},
  {practiceId:'frames',type:'STORYBOARD',stem:'read',frames:[{frameId:'a',text:'a'},{frameId:'b',text:'b'}],feedback:'done'},
  {practiceId:'staged',type:'STAGED_CONFIRMATION',stem:'begin',feedback:'complete',stages:[{stageId:'INITIAL',prompt:'draft',maxLength:20},
    {stageId:'FEEDBACK',text:'after draft'}, {stageId:'REVISION',prompt:'revise',maxLength:20}]},
] }
export const localPractice=['SINGLE_CHOICE','SJT_SINGLE'].map((type,n)=>({itemId:'local'+n, type,stem:'synthetic',feedback:'fixed',
    ...(n===0?{confidenceValues:[25,50,75,95]}:{}),options:['a','b','c','d'].map(optionId=>({optionId,text:optionId,score:0}))}))
