import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { Store } from '../src/store.mjs';
import { dispatch } from '../src/tools.mjs';

test('a short dispatch preserves agreed edits and exclusions for a fresh worker', t => {
  const dir = mkdtempSync(join(tmpdir(), 'workbench-handoff-'));
  let store = new Store(dir);
  t.after(() => {
    store.close();
    rmSync(dir, {recursive:true, force:true});
  });
  const boardId = store.create('Handoff fixture',{planRequired:false}).id;
  const plan = 'Draft v3. A: Keep paragraphs 1–2 verbatim. B: Add one citation after sentence 3. C: Rewrite only paragraph 4. Reject a full rewrite: preserve agreed text.';
  const lead = {boardId, nodeKind:'member', nodeId:'lead'};
  dispatch(store, 'team_append_record', {...lead, recordId:'plan-v3', role:'note', text:plan, evidence:'Approved fixture decisions'});
  const description = `plan-v3 — ${plan} Verify the diff against A, B and C.`;
  const task = dispatch(store, 'team_create_task', {boardId, title:'Introduction', description}).board.tasks[0];
  const instructions = 'Proceed with the approved plan.';
  const run = dispatch(store, 'team_request_execution', {
    boardId, taskId:task.id, expectedTaskRevision:task.revision, instructions
  }).board.runs[0];
  store.close();
  store = new Store(dir);
  const result = dispatch(store, 'team_get_request', {boardId, requestId:run.id, kind:'execution'});
  assert.equal(result.task.description, description);
  assert.equal(result.request.instructions, instructions);
  assert.equal(dispatch(store, 'team_read_records', lead).records.find(r => r.recordId === 'plan-v3').text, plan);
});

test('compact lead request returns exact saved instructions and revisions without unrelated board/history content',t=>{
 const dir=mkdtempSync(join(tmpdir(),'workbench-request-')),s=new Store(dir);
 t.after(()=>{s.close();assert(resolve(dir).startsWith(resolve(tmpdir())+sep));rmSync(dir,{recursive:true,force:true});});
 let b=s.create('Synthetic request fixture',{planRequired:false});const id=b.id;
 const root='00000000-0000-4000-8000-000000000951',child='00000000-0000-4000-8000-000000000952';
 b=s.bind(id,root,b.revision);b=s.createTask(id,{title:'Requested fixture',description:'EXACT_REQUEST_INSTRUCTIONS'});
 const task=b.tasks[0];s.createTask(id,{title:'UNRELATED_PRIVATE_TASK_FIXTURE',description:'UNRELATED_DESCRIPTION_FIXTURE'});
 b=dispatch(s,'team_request_execution',{boardId:id,taskId:task.id,expectedTaskRevision:task.revision}).board;
 const request=b.runs[0],result=dispatch(s,'team_get_request',{boardId:id,requestId:request.id,kind:'execution'});
 assert.equal(result.task.description,'EXACT_REQUEST_INSTRUCTIONS');assert.equal(result.request.scopeSnapshot.description,'EXACT_REQUEST_INSTRUCTIONS');assert.equal(result.task.revision,task.revision);
 assert.equal(result.parent.nativeId,root);assert(!JSON.stringify(result).includes('UNRELATED_'));
 assert(!Object.hasOwn(result.board,'tasks'));assert(!Object.hasOwn(result.board,'events'));
 s.reportMember(id,{memberId:'a',name:'Child fixture',nativeId:child,status:'unknown',evidence:'Synthetic member'});
 const action=dispatch(s,'team_request_host_action',{boardId:id,memberId:'a',kind:'navigate',expectedNativeId:child}).action;
 const navigation=dispatch(s,'team_get_request',{boardId:id,requestId:action.id,kind:'host-action'});
 assert.equal(navigation.target.nativeId,child);assert.equal(navigation.parent.nativeId,root);
 assert.throws(()=>dispatch(s,'team_get_request',{boardId:id,requestId:'not-this-request',kind:'execution'}),{code:'REQUEST_NOT_FOUND'});
});
