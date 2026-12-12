import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { dispatch } from '../src/tools.mjs';

const rootId='00000000-0000-4000-8000-000000000781';
const childId='00000000-0000-4000-8000-000000000782';
function planInput(board, version=0, amendment={}) {
  return {boardId:board.id,expectedRevision:board.revision,expectedPlanVersion:version,
    title:'Approved revision fixture',source:'Current conversation: explicitly agreed fixture decisions',
    approvalEvidence:'User explicitly approved the listed fixture decisions in this synthetic test.',
    decisions:[
      {id:'D1',instruction:'Retain the exact approved changes and do not broaden the edit.',
        preserve:['Keep paragraphs 1 and 2 verbatim.'],forbidden:['Do not rewrite the whole introduction.'],
        rejected:[{approach:'Rewrite the whole introduction.',reason:'The agreed change is limited to paragraph 4 and must retain the settled wording elsewhere.'}],
        acceptance:[{id:'C1',text:'A diff confirms paragraphs 1 and 2 are byte-for-byte unchanged.'},
          {id:'C2',text:'Only paragraph 4 changes.'}]},
      {id:'D2',instruction:'Add exactly one citation after sentence 3.',
        preserve:[],forbidden:['Do not add a second citation.'],rejected:[],
        acceptance:[{id:'C1',text:'Exactly one citation follows sentence 3.'}]}
    ],confirmed:true,...amendment};
}
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'team-workbench-plan-'));
  const store=new Store(dir);
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
  const board=store.create('Approved plan fixture');
  const call=(name,args={})=>dispatch(store,name,{boardId:board.id,...args});
  const setPlan=(expected=0,amendment={})=>call('team_set_plan',planInput(store.view(board.id),expected,amendment));
  const create=(title,decisionIds,criterionIds,description='Exact operation limited to the linked approved decisions.')=>
    call('team_create_task',{title,description,decisionIds,acceptanceScope:decisionIds.map((decisionId,index)=>({
      decisionId,criterionIds:criterionIds[index]
    }))});
  return {dir,store,board,call,setPlan,create};
}
function ensurePlanCoverage(f) {
  const board=f.store.view(f.board.id),plan=board.planVersions.at(-1);
  const covered=new Set(board.tasks.filter(task=>task.status!=='deleted'&&task.planVersion===plan.version)
    .flatMap(task=>(task.acceptanceScope??[]).flatMap(scope=>scope.criterionIds.map(id=>`${scope.decisionId}::${id}`))));
  for(const decision of plan.decisions)for(const criterion of decision.acceptance){
    if(!covered.has(`${decision.id}::${criterion.id}`))f.create(`Coverage ${decision.id} ${criterion.id}`,[decision.id],[[criterion.id]],
      `Carry out only ${decision.id} and verify ${criterion.id}.`);
  }
  return f.store.view(f.board.id);
}
function taskForCriterion(f,decisionId,criterionId) {
  return f.store.view(f.board.id).tasks.find(task=>task.status!=='deleted'&&task.planVersion===1&&
    task.acceptanceScope?.some(scope=>scope.decisionId===decisionId&&scope.criterionIds.includes(criterionId)));
}
const acceptance=(decisionId,criterionId,evidence='Verified against the recorded fixture artifact')=>
  ({decisionId,criterionId,status:'pass',evidence});
function completeRun(f,task,checks) {
  ensurePlanCoverage(f);
  let board=f.store.view(f.board.id);
  board=f.call('team_request_execution',{taskId:task.id,expectedTaskRevision:task.revision,
    instructions:'Continue only within the approved snapshot.'}).board;
  let run=board.runs.at(-1);
  board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'dispatched',
    runtimeRef:'/root/fixture-worker',evidence:'Synthetic host spawn receipt'}).board;
  run=board.runs.at(-1);
  board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'running',evidence:'Synthetic worker start'}).board;
  run=board.runs.at(-1);
  board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'report_result',
    result:'Synthetic result checked',artifacts:['output.txt'],evidence:'Synthetic worker result'}).board;
  run=board.runs.at(-1);
  board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'confirm',
    acceptanceChecks:checks,evidence:'Lead checked each approved acceptance criterion'}).board;
  return board;
}

test('approved plan must be explicit, versioned, and read back before tasks can link to it',t=>{
  const f=fixture(t);let board=f.store.view(f.board.id);
  assert.throws(()=>f.call('team_set_plan',{...planInput(board),confirmed:false}),{code:'CONFIRMATION_REQUIRED'});
  const saved=f.setPlan();
  assert.throws(()=>f.call('team_create_task',{title:'Rewrite',description:'Rewrite broadly'}),{code:'PLAN_DECISIONS_REQUIRED'});
  assert.equal(saved.plan.version,1);
  assert.deepEqual(saved.plan.decisions[0].preserve,['Keep paragraphs 1 and 2 verbatim.']);
  assert.deepEqual(saved.plan.decisions[0].rejected,[{approach:'Rewrite the whole introduction.',
    reason:'The agreed change is limited to paragraph 4 and must retain the settled wording elsewhere.'}]);
  assert.deepEqual(saved.plan.decisions[0].acceptance,[{id:'C1',text:'A diff confirms paragraphs 1 and 2 are byte-for-byte unchanged.'},{id:'C2',text:'Only paragraph 4 changes.'}]);
  assert.throws(()=>f.call('team_create_task',{title:'Unmapped task',description:'Rewrite everything.',decisionIds:['D1']}),
    {code:'PLAN_ACCEPTANCE_SCOPE_REQUIRED'});
  const task=f.create('Edit paragraph four',['D1'],[['C2']]).board.tasks[0];
  assert.deepEqual(task.decisionIds,['D1']);
  assert.deepEqual(task.acceptanceScope,[{decisionId:'D1',criterionIds:['C2']}]);
});

test('agreed-plan mode blocks task creation until the exact approved plan is registered',t=>{
  const dir=mkdtempSync(join(tmpdir(),'team-workbench-plan-required-')),store=new Store(dir);
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
  let board=dispatch(store,'team_create_board',{title:'Strict approved-plan board',planRequired:true}).board;
  assert.equal(board.planRequired,true);
  assert.throws(()=>dispatch(store,'team_create_task',{boardId:board.id,title:'Unmapped task',description:'A plausible summary.'}),
    {code:'PLAN_REQUIRED'});
  const saved=dispatch(store,'team_set_plan',planInput(board));
  assert.equal(saved.board.planRequired,true);
  board=dispatch(store,'team_create_task',{boardId:board.id,title:'Exact scoped task',
    description:'Carry out only decision D1 criterion C1.',decisionIds:['D1'],
    acceptanceScope:[{decisionId:'D1',criterionIds:['C1']}] }).board;
  assert.equal(board.tasks.length,1);
});

test('dispatch is blocked until every approved criterion is mapped to a current task',t=>{
  const f=fixture(t);f.setPlan();
  const task=f.create('Retain approved text',['D1'],[['C1']]).board.tasks[0];
  assert.throws(()=>f.call('team_request_execution',{taskId:task.id,expectedTaskRevision:task.revision}),
    {code:'PLAN_COVERAGE_REQUIRED'});
  ensurePlanCoverage(f);
  const board=f.call('team_request_execution',{taskId:task.id,expectedTaskRevision:task.revision}).board;
  assert.equal(board.runs.length,1);
});

test('dispatch freezes decision text and exact criterion scope; subsequent task edits are blocked',t=>{
  const f=fixture(t);f.setPlan();
  let board=f.create('Retain approved text',['D1'],[['C1']]).board;
  board=ensurePlanCoverage(f);
  const task=board.tasks[0];
  board=f.call('team_request_execution',{taskId:task.id,expectedTaskRevision:task.revision,
    instructions:'Do not broaden the requested edit.'}).board;
  const run=board.runs[0];
  assert.deepEqual(run.scopeSnapshot.decisions[0].preserve,['Keep paragraphs 1 and 2 verbatim.']);
  assert.deepEqual(run.scopeSnapshot.decisions[0].rejected,[{approach:'Rewrite the whole introduction.',
    reason:'The agreed change is limited to paragraph 4 and must retain the settled wording elsewhere.'}]);
  assert.equal(run.scopeSnapshot.decisions[0].instruction,'Retain the exact approved changes and do not broaden the edit.');
  assert.deepEqual(run.scopeSnapshot.acceptanceCriteria,[{decisionId:'D1',criterionId:'C1',
    text:'A diff confirms paragraphs 1 and 2 are byte-for-byte unchanged.'}]);
  assert.equal(run.instructions,'Do not broaden the requested edit.');
  assert.throws(()=>f.call('team_update_task',{taskId:task.id,expectedRevision:task.revision,actorId:'lead',action:'edit',
    title:'Changed',description:'Rewrite all paragraphs',decisionIds:['D1'],acceptanceScope:[{decisionId:'D1',criterionIds:['C1']}],
    changeSummary:'Fixture change',confirmed:true}),{code:'TASK_SCOPE_FROZEN'});
  const compact=f.call('team_get_request',{kind:'execution',requestId:run.id});
  assert.equal(compact.task.description,task.description);
  assert.deepEqual(compact.task.scopeSnapshot,run.scopeSnapshot);
  assert(!JSON.stringify(compact).includes('UNRELATED'));
});

test('nested execution is restricted to its exact active parent run and criterion IDs',t=>{
  const f=fixture(t);f.setPlan();
  let board=f.create('Parent owns unchanged text',['D1'],[['C1']]).board;
  board=ensurePlanCoverage(f);
  let task=board.tasks[0];
  board=f.call('team_request_execution',{taskId:task.id,expectedTaskRevision:task.revision}).board;
  let run=board.runs[0];
  board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'dispatched',
    runtimeRef:'/root/parent',evidence:'Parent spawned'}).board;
  run=board.runs[0];
  board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'running',evidence:'Parent running'}).board;
  const parentMemberId=run.memberId;
  let child=f.create('Out of scope criterion',['D1'],[['C2']]).board.tasks.at(-1);
  assert.throws(()=>f.call('team_request_execution',{taskId:child.id,expectedTaskRevision:child.revision,parentMemberId}),
    {code:'PLAN_SCOPE_EXPANSION'});
  child=f.create('Different decision',['D2'],[['C1']]).board.tasks.at(-1);
  assert.throws(()=>f.call('team_request_execution',{taskId:child.id,expectedTaskRevision:child.revision,parentMemberId}),
    {code:'PLAN_SCOPE_EXPANSION'});
  child=f.create('In-scope child',['D1'],[['C1']]).board.tasks.at(-1);
  board=f.call('team_request_execution',{taskId:child.id,expectedTaskRevision:child.revision,parentMemberId}).board;
  const childRun=board.runs.at(-1);
  assert.deepEqual(childRun.scopeSnapshot.inheritedDecisionIds,['D1']);
  assert.deepEqual(childRun.scopeSnapshot.inheritedConstraints,[
    {decisionId:'D1',kind:'preserve',text:'Keep paragraphs 1 and 2 verbatim.'},
    {decisionId:'D1',kind:'forbidden',text:'Do not rewrite the whole introduction.'},
    {decisionId:'D1',kind:'rejected',approach:'Rewrite the whole introduction.',
      reason:'The agreed change is limited to paragraph 4 and must retain the settled wording elsewhere.'}
  ]);
});

test('manual completion, incomplete or failing checks, and missing plan coverage cannot be accepted',t=>{
  const f=fixture(t);f.setPlan();
  let board=f.create('Keep paragraphs',['D1'],[['C1']]).board;
  board=ensurePlanCoverage(f);
  const first=taskForCriterion(f,'D1','C1');
  assert.throws(()=>f.call('team_update_task',{taskId:first.id,expectedRevision:first.revision,actorId:'lead',action:'complete',
    confirmed:true,acceptanceChecks:[]}),{code:'ACCEPTANCE_INCOMPLETE'});
  board=f.call('team_request_execution',{taskId:first.id,expectedTaskRevision:first.revision}).board;
  let run=board.runs.at(-1);
  board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'dispatched',runtimeRef:'/root/first',evidence:'Spawned'}).board;
  run=board.runs.at(-1);board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'running',evidence:'Started'}).board;
  run=board.runs.at(-1);board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'report_result',result:'Done',evidence:'Reported'}).board;
  run=board.runs.at(-1);
  assert.throws(()=>f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'confirm',
    acceptanceChecks:[],evidence:'Missing check'}),{code:'ACCEPTANCE_INCOMPLETE'});
  assert.throws(()=>f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'confirm',
    acceptanceChecks:[{...acceptance('D1','C1'),status:'fail'}],evidence:'Failed check'}),{code:'ACCEPTANCE_FAILED'});
  board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'confirm',
    acceptanceChecks:[acceptance('D1','C1')],evidence:'Passed'}).board;
  assert.throws(()=>f.call('team_finalize_plan',{expectedRevision:board.revision,expectedPlanVersion:1,
    confirmed:true,evidence:'Incomplete fixture'}),{code:'PLAN_COVERAGE_INCOMPLETE'});
  board=completeRun(f,taskForCriterion(f,'D1','C2'),[acceptance('D1','C2')]);
  board=completeRun(f,taskForCriterion(f,'D2','C1'),[acceptance('D2','C1')]);
  const accepted=f.call('team_finalize_plan',{expectedRevision:board.revision,expectedPlanVersion:1,
    confirmed:true,evidence:'Every approved criterion was diff-checked.'});
  assert.equal(accepted.planAcceptance.coverage.length,2);
  assert.equal(accepted.board.planVersions.at(-1).status,'accepted');
});

test('a lead can complete non-agent work only after confirmed criterion-by-criterion evidence',t=>{
  const f=fixture(t);f.setPlan();
  let board=f.create('Check unchanged paragraphs',['D1'],[['C1']]).board;
  let task=board.tasks[0];
  board=f.call('team_update_task',{taskId:task.id,expectedRevision:task.revision,actorId:'lead',action:'claim'}).board;
  task=board.tasks[0];
  assert.throws(()=>f.call('team_update_task',{taskId:task.id,expectedRevision:task.revision,actorId:'lead',action:'complete',
    confirmed:true,acceptanceChecks:[{...acceptance('D1','C1'),evidence:' '}]}),{code:'ACCEPTANCE_FAILED'});
  board=f.call('team_update_task',{taskId:task.id,expectedRevision:task.revision,actorId:'lead',action:'complete',
    confirmed:true,acceptanceChecks:[acceptance('D1','C1','Compared the saved diff; paragraphs 1 and 2 are unchanged.')]}).board;
  assert.equal(board.tasks[0].status,'completed');
  assert.equal(board.tasks[0].acceptanceResults[0].source,'lead-recorded');
});

test('completed acceptance evidence cannot survive a scope edit or reopen',t=>{
  const f=fixture(t);f.setPlan();
  let board=f.create('Check unchanged paragraphs',['D1'],[['C1']]).board;
  let task=board.tasks[0];
  board=f.call('team_update_task',{taskId:task.id,expectedRevision:task.revision,actorId:'lead',action:'claim'}).board;
  task=board.tasks[0];
  board=f.call('team_update_task',{taskId:task.id,expectedRevision:task.revision,actorId:'lead',action:'complete',
    confirmed:true,acceptanceChecks:[acceptance('D1','C1','Compared the saved diff; paragraphs 1 and 2 are unchanged.')]}).board;
  task=board.tasks[0];
  assert.throws(()=>f.call('team_update_task',{taskId:task.id,expectedRevision:task.revision,actorId:'lead',action:'edit',
    title:'Change scope',description:'Replace the criterion.',decisionIds:['D1'],
    acceptanceScope:[{decisionId:'D1',criterionIds:['C2']}],changeSummary:'Synthetic scope change',confirmed:true}),
  {code:'TASK_SCOPE_FROZEN'});
  board=f.call('team_update_task',{taskId:task.id,expectedRevision:task.revision,actorId:'lead',action:'reopen'}).board;
  task=board.tasks[0];
  assert.equal(task.acceptanceResults,undefined);
  assert.equal(task.acceptanceHistory.length,1);
  board=f.call('team_update_task',{taskId:task.id,expectedRevision:task.revision,actorId:'lead',action:'edit',
    title:'Check paragraph four',description:'Only inspect paragraph four.',decisionIds:['D1'],
    acceptanceScope:[{decisionId:'D1',criterionIds:['C2']}],changeSummary:'Synthetic approved task boundary adjustment',confirmed:true}).board;
  assert.deepEqual(board.tasks[0].acceptanceScope,[{decisionId:'D1',criterionIds:['C2']}]);
  assert.equal(board.tasks[0].acceptanceResults,undefined);
});

test('plan amendments require a new version and old tasks keep their source version',t=>{
  const f=fixture(t);let board=f.setPlan().board;
  board=f.create('Retain text',['D1'],[['C1']]).board;
  board=ensurePlanCoverage(f);
  const oldTask=board.tasks[0];
  board=f.call('team_request_execution',{taskId:oldTask.id,expectedTaskRevision:oldTask.revision}).board;
  const originalRun=board.runs[0];
  assert.throws(()=>f.call('team_set_plan',{...planInput(board,1,{changeSummary:'Fixture amendment'})}),
    {code:'PLAN_RUN_ACTIVE'});
  board=f.call('team_record_execution',{runId:originalRun.id,expectedRevision:originalRun.revision,action:'fail',
    result:'Synthetic failure',evidence:'Stop active request'}).board;
  const amendment=f.call('team_set_plan',{...planInput(board,1,{changeSummary:'User approved a changed acceptance boundary.'})});
  assert.equal(amendment.plan.version,2);
  assert.equal(amendment.board.planVersions[0].status,'superseded');
  assert.equal(amendment.board.tasks[0].planVersion,1);
  assert.equal(amendment.board.tasks[0].planNeedsUpdate,true);
  assert.equal(amendment.board.runs[0].scopeSnapshot.planVersion,1);
  assert.throws(()=>f.call('team_request_execution',{taskId:oldTask.id,expectedTaskRevision:amendment.board.tasks[0].revision}),
    {code:'PLAN_REVISION_REQUIRED'});
});

test('native Hook updates do not detach a member from its frozen execution scope on continuation',t=>{
  const f=fixture(t);let board=f.store.bind(f.board.id,rootId,f.store.view(f.board.id).revision);
  board=f.setPlan().board;
  const member=f.store.reportMember(f.board.id,{memberId:'native-child',name:'Fixture child',parentId:'lead',nativeId:childId,
    nativeIdSource:'host-spawn-receipt',status:'working',evidence:'Synthetic exact spawn identity'});
  board=f.store.view(f.board.id);
  const task=f.create('Keep approved text',['D1'],[['C1']]).board.tasks[0];
  ensurePlanCoverage(f);
  board=f.call('team_request_execution',{taskId:task.id,expectedTaskRevision:task.revision}).board;
  const run=board.runs[0];
  board=f.call('team_record_execution',{runId:run.id,expectedRevision:run.revision,action:'dispatched',nativeId:childId,
    runtimeRef:'/root/exact-child',evidence:'Exact native spawn receipt'}).board;
  f.store.transact(f.board.id,current=>{
    const target=current.members.find(item=>item.id==='native-child');
    target.nativeTopology={source:'app-server.thread/read metadata',rootThreadId:rootId,parentThreadId:rootId};
  });
  assert.equal(f.store.observeHook({hook_event_name:'SubagentStart',session_id:rootId,agent_id:childId,agent_type:'worker'}),1);
  const observed=f.store.view(f.board.id).members.find(item=>item.id==='native-child');
  assert.equal(observed.executionRunId,run.id);
  assert.equal(observed.runtimeRef,'/root/exact-child');
  const action=f.call('team_request_host_action',{memberId:'native-child',kind:'resume',expectedNativeId:childId,
    instructions:'Continue the same approved work.'}).action;
  const request=f.call('team_get_request',{kind:'host-action',requestId:action.id});
  assert.equal(request.request.continuationOfRunId,run.id);
  assert.deepEqual(request.request.scopeSnapshot,run.scopeSnapshot);
  assert.equal(request.task.description,task.description);
});
