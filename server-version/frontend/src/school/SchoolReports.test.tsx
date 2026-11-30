import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SchoolParentReports, SchoolStudentReportConsent, SchoolStudentFeedback, SchoolDisclosureOfficers, SchoolProfessionalReports } from './SchoolReports'
import type { SchoolApi } from './SchoolRecovery'

const CHILD_A='00000000-0000-4000-8000-000000000001'
const CHILD_B='00000000-0000-4000-8000-000000000002'
const ARTIFACT='00000000-0000-4000-8000-000000000003'

describe('Huischool report privacy and lifecycle UI', () => {
  it('retries an uncertain disclosure command with the same key and uses a different key for revoke',async()=>{
    const confirm=vi.spyOn(window,'confirm').mockReturnValue(true)
    let attempts=0,granted=false
    const keys:string[]=[]
    const api=vi.fn(async(_path:string,method='GET',payload?:any)=>{
      if(method==='POST'){
        keys.push(payload.commandKey);attempts++
        if(attempts===1)throw Error('响应未确认，请重试')
        granted=!granted;return {}
      }
      return {list:[{membershipId:'staff',displayName:'心理教师',hasPsychology:true,hasDisclosure:granted}]}
    })
    render(<SchoolDisclosureOfficers api={api as SchoolApi} organizationId={CHILD_A}/>)
    fireEvent.click(await screen.findByRole('button',{name:'授予专项披露能力'}))
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button',{name:'授予专项披露能力'}))
    fireEvent.click(await screen.findByRole('button',{name:'撤销披露能力'}))
    await screen.findByRole('button',{name:'授予专项披露能力'})
    expect(keys).toHaveLength(3);expect(keys[0]).toMatch(/^[a-f0-9-]{36}$/)
    expect(keys[1]).toBe(keys[0]);expect(keys[2]).not.toBe(keys[0])
    confirm.mockRestore()
  })
  it('never displays a report solely from an ACTIVE relationship',async()=>{
    const api=vi.fn(async(path:string)=>{
      if(path==='/reports/parent/children')return {list:[{childId:CHILD_A,relationshipId:'link-a'}],hasMore:false}
      if(path.includes('/reports/parent/children/'+CHILD_A+'/reports'))return {list:[],hasMore:false}
      throw new Error('unexpected call '+path)
    })
    render(<SchoolParentReports api={api as SchoolApi}/>)
    const child=await screen.findByRole('button',{name:'孩子 1 的获准反馈'})
    expect(screen.queryByText('私密个人分数')).not.toBeInTheDocument()
    fireEvent.click(child)
    expect(await screen.findByText('该孩子目前没有完成全部单份授权步骤的家长报告。')).toBeInTheDocument()
    expect(api.mock.calls.every(([path])=>path.startsWith('/reports/parent/'))).toBe(true)
  })
  it('clears a previous child report immediately when selecting another child',async()=>{
    const api=vi.fn(async(path:string)=>{
      if(path==='/reports/parent/children')return {list:[
        {childId:CHILD_A,relationshipId:'link-a'}, {childId:CHILD_B,relationshipId:'link-b'},
      ]}
      if(path==='/reports/parent/children/'+CHILD_A+'/reports')return {list:[{id:ARTIFACT,title:'孩子甲的反馈',mode:'EDUCATIONAL_SUMMARY'}]}
      if(path==='/reports/parent/children/'+CHILD_B+'/reports')return {list:[]}
      if(path==='/reports/parent/children/'+CHILD_A+'/reports/'+ARTIFACT)return {
        audience:'PARENT',title:'孩子甲的反馈',mode:'EDUCATIONAL_SUMMARY',summary:'仅用于受控查看的内容',blocks:[],
      }
      throw Error('unexpected call '+path)
    })
    render(<SchoolParentReports api={api as SchoolApi}/>)
    fireEvent.click(await screen.findByRole('button',{name:'孩子 1 的获准反馈'}))
    fireEvent.click(await screen.findByRole('button',{name:'查看已授权反馈'}))
    expect(await screen.findByText('仅用于受控查看的内容')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:'孩子 2 的获准反馈'}))
    expect(screen.queryByText('仅用于受控查看的内容')).not.toBeInTheDocument()
    expect(await screen.findByText('该孩子目前没有完成全部单份授权步骤的家长报告。')).toBeInTheDocument()
  })
  it('discards a delayed former child response after switching to another child',async()=>{
    let finishOld:((value:any)=>void)|undefined
    const oldReport=new Promise(resolve=>{finishOld=resolve})
    const api=vi.fn(async(path:string)=>{
      if(path==='/reports/parent/children')return {list:[
        {childId:CHILD_A,relationshipId:'link-a'},{childId:CHILD_B,relationshipId:'link-b'},
      ]}
      if(path==='/reports/parent/children/'+CHILD_A+'/reports')return {
        list:[{id:ARTIFACT,title:'旧孩子报告入口',mode:'EDUCATIONAL_SUMMARY'}],
      }
      if(path==='/reports/parent/children/'+CHILD_A+'/reports/'+ARTIFACT)return oldReport
      if(path==='/reports/parent/children/'+CHILD_B+'/reports')return {list:[]}
      throw Error('unexpected path '+path)
    })
    render(<SchoolParentReports api={api as SchoolApi}/>)
    fireEvent.click(await screen.findByRole('button',{name:'孩子 1 的获准反馈'}))
    fireEvent.click(await screen.findByRole('button',{name:'查看已授权反馈'}))
    // Child selector remains usable while the first child's detail is pending.
    fireEvent.click(screen.getByRole('button',{name:'孩子 2 的获准反馈'}))
    expect(await screen.findByText('该孩子目前没有完成全部单份授权步骤的家长报告。')).toBeInTheDocument()
    finishOld?.({audience:'PARENT',title:'旧报告',mode:'EDUCATIONAL_SUMMARY',summary:'不得重现的旧私密内容',blocks:[]})
    await waitFor(()=>expect(screen.queryByText('不得重现的旧私密内容')).not.toBeInTheDocument())
    expect(screen.queryByText('旧报告')).not.toBeInTheDocument()
  })
  it('shows a cognitive parent entry only for the verified publication and reads the existing grant', async () => {
    const base='/reports/parent/children/'+CHILD_A+'/reports'
    const api=vi.fn(async(path:string)=>{
      if(path==='/reports/parent/children')return {list:[{childId:CHILD_A,relationshipId:'link-a'}]}
      if(path===base)return {list:[
        {id:ARTIFACT,title:'获准认知反馈',mode:'EDUCATIONAL_SUMMARY',cognitiveAbilityProductId:'ENMR'},
        {id:CHILD_B,title:'其他学习反馈',mode:'COMPLETION_ONLY'},
      ]}
      if(path===base+'/'+ARTIFACT+'/cognitive-ability')return {
        audience:'PARENT',productId:'ENMR',referenceMode:'none',title:'获准认知反馈',
        mode:'EDUCATIONAL_SUMMARY',summary:'分享描述性认知活动建议',blocks:[],
      }
      throw new Error('unexpected '+path)
    })
    render(<SchoolParentReports api={api as SchoolApi}/>)
    fireEvent.click(await screen.findByRole('button',{name:'孩子 1 的获准反馈'}))
    expect(within((await screen.findByRole('heading',{name:'其他学习反馈'})).closest('article')!)
      .queryByRole('button',{name:'查看已授权认知任务反馈'})).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:'查看已授权认知任务反馈'}))
    expect(await screen.findByText('分享描述性认知活动建议')).toBeInTheDocument()
    expect(api).toHaveBeenLastCalledWith(base+'/'+ARTIFACT+'/cognitive-ability')
  })

  it('opens a discovered professional cognitive report and clears a pending response after changing schools', async () => {
    const one='/reports/professional/organizations/'+CHILD_A
    const two='/reports/professional/organizations/'+CHILD_B
    const report={schemaVersion:1,audience:'professional',productId:'ENMR',referenceMode:'none',complete:true,
      title:'矩阵推理专业报告',interpretation:'来自本次固定表单',
      tasks:[{taskId:'R01',label:'选择式矩阵推理',state:'descriptive',numerator:1,denominator:2}]}
    let resolveOld:(value:typeof report)=>void=()=>{}
    let loads=0
    const delayed=new Promise<typeof report>(resolve=>{resolveOld=resolve})
    const api=vi.fn(async(path:string)=>{
      if(path===one+'/artifacts')return {list:[],cognitiveAbility:{list:[{
        executionId:ARTIFACT,subjectAlias:'林-AB12CD34EF56',completedAt:'2026-11-30T00:00:00.000Z',productId:'ENMR',
      }]}}
      if(path===two+'/artifacts')return {list:[],cognitiveAbility:{list:[]}}
      if(path===one+'/executions/'+ARTIFACT+'/cognitive-ability')return ++loads===1?report:delayed
      throw new Error('unexpected '+path)
    })
    const {rerender}=render(<SchoolProfessionalReports api={api as SchoolApi} organizationId={CHILD_A}/>)
    const open=await screen.findByRole('button',{name:'查看已授权认知任务报告'})
    expect(screen.getByRole('heading',{name:'学生编号：林-AB12CD34EF56'})).toBeInTheDocument()
    fireEvent.click(open)
    expect(await screen.findByText('来自本次固定表单')).toBeInTheDocument()
    expect(api).toHaveBeenLastCalledWith(one+'/executions/'+ARTIFACT+'/cognitive-ability')
    fireEvent.click(screen.getByRole('button',{name:'关闭当前报告'}))
    fireEvent.click(open)
    rerender(<SchoolProfessionalReports api={api as SchoolApi} organizationId={CHILD_B}/>)
    expect(screen.queryByText('来自本次固定表单')).not.toBeInTheDocument()
    expect(await screen.findByText('当前没有符合权限与科学发布条件的专业报告。')).toBeInTheDocument()
    resolveOld(report)
    await waitFor(()=>expect(screen.queryByText('来自本次固定表单')).not.toBeInTheDocument())
    expect(screen.queryByRole('button',{name:'查看已授权认知任务报告'})).not.toBeInTheDocument()
  })

  it('students cannot share a report merely because the parent link is active',async()=>{
    const api=vi.fn(async(path:string)=>{
      if(path==='/parent-links')return {list:[{id:'link-1',status:'ACTIVE'}]}
      if(path==='/reports/relationships/link-1/options')return {list:[],truncated:false}
      throw Error('unexpected call '+path)
    })
    render(<SchoolStudentReportConsent api={api as SchoolApi}/>)
    const button=await screen.findByRole('button',{name:'查看第 1 位已关联家长的可分享报告'})
    fireEvent.click(button)
    expect(await screen.findByText('目前没有经过审核且允许分享的家长版报告。')).toBeInTheDocument()
    expect(api.mock.calls.every(([path])=>path==='/parent-links'||path.startsWith('/reports/relationships/'))).toBe(true)
  })
  it('does not invent scientific explanations for an unpublished longitudinal feedback',async()=>{
    const api=vi.fn(async()=>({list:[],truncated:false}))
    render(<SchoolStudentFeedback api={api as SchoolApi}/>)
    expect(await screen.findByText(/目前没有已生成且适合向你展示的纵向反馈/)).toBeInTheDocument()
    expect(screen.queryByText(/诊断结果：/)).not.toBeInTheDocument()
  })
  it('cannot grant parent disclosure to a person without psychology capability',async()=>{
    const api=vi.fn(async()=>({list:[{membershipId:'one',displayName:'校园心理老师',hasPsychology:false,hasDisclosure:false}]}))
    render(<SchoolDisclosureOfficers api={api as SchoolApi} organizationId={CHILD_A}/>)
    expect(await screen.findByRole('button',{name:'授予专项披露能力'})).toBeDisabled()
    expect(api).toHaveBeenCalledTimes(1)
  })
  it('admin issues only an explicit PARENT_REPORT_DISCLOSURE grant',async()=>{
    const confirm=vi.spyOn(window,'confirm').mockReturnValue(true)
    const api=vi.fn(async(path:string,method='GET',payload?:unknown)=>{
      if(method==='POST') {
        expect(path).toBe('/organizations/'+CHILD_A+'/memberships/staff-one/capabilities')
        expect(payload).toEqual({capability:'PARENT_REPORT_DISCLOSURE',commandKey:expect.any(String)})
        return {}
      }
      return {list:[{membershipId:'staff-one',displayName:'学校心理教师',hasPsychology:true,hasDisclosure:false}]}
    })
    render(<SchoolDisclosureOfficers api={api as SchoolApi} organizationId={CHILD_A}/>)
    fireEvent.click(await screen.findByRole('button',{name:'授予专项披露能力'}))
    await waitFor(()=>expect(api).toHaveBeenCalledWith(expect.stringContaining('/memberships/staff-one/capabilities'),'POST',{capability:'PARENT_REPORT_DISCLOSURE',commandKey:expect.any(String)}))
    confirm.mockRestore()
  })

})

it('replaces student feedback loading with its read error without a false empty state',async()=>{
 const api=vi.fn(async()=>{throw Error('反馈读取失败')})
 render(<SchoolStudentFeedback api={api as SchoolApi}/>)
 expect(screen.getByRole('status')).toHaveTextContent('正在读取允许查看的个人纵向记录')
 expect(await screen.findByRole('alert')).toHaveTextContent('反馈读取失败')
 expect(screen.queryByRole('status')).not.toBeInTheDocument()
 expect(screen.queryByText('暂无可查看的反馈')).not.toBeInTheDocument()
 expect(api.mock.calls).toEqual([['/reports/student/longitudinal']])
})
