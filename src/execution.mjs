import { randomUUID } from 'node:crypto';
import { requireValue, text } from './validation.mjs';
import { observation } from './browse.mjs';
const stamp = () => new Date().toISOString();
const terminal = new Set(['succeeded', 'failed']);
const key = (decisionId, criterionId) => `${decisionId}::${criterionId}`;

// Native agents are started by the lead's host tools, never by this MCP server.
// Receipts remain lead/worker reports, not authenticated runtime telemetry.
export function requestExecution(store, input) {
  return store.transact(input.boardId, b => {
    requireValue(!b.archivedAt, 'BOARD_ARCHIVED', 'Restore the workbench before requesting new execution');
    requireValue(!b.members.find(m=>m.id===(input.parentMemberId ?? 'lead'))?.historyOnly, 'HISTORICAL_BINDING', 'A historical member cannot parent a new binding execution');
    const t = b.tasks.find(t => t.id === input.taskId && t.status !== 'deleted');
    requireValue(t, 'TASK_NOT_FOUND', 'Task not found');
    requireValue(t.revision === input.expectedTaskRevision, 'STALE_REVISION', 'Task changed; refresh first');
    const plan = b.planVersions?.at(-1) ?? null;
    requireValue(plan || !b.planRequired,'PLAN_REQUIRED','This workbench requires an approved plan before executing tasks');
    let scopeSnapshot = {title:t.title, description:t.description ?? '', decisionIds:[], decisions:[], acceptanceScope:[],
      acceptanceCriteria:[], inheritedDecisionIds:[], inheritedDecisions:[], inheritedAcceptanceCriteria:[], inheritedConstraints:[],
      planVersion:null, taskRevision:t.revision};
    if (plan) {
      requireValue(plan.status === 'active' && t.planVersion === plan.version && !t.planNeedsUpdate,
        'PLAN_REVISION_REQUIRED', 'Update this task against the current approved plan before dispatch');
      const requiredCriteria=plan.decisions.flatMap(decision=>decision.acceptance.map(criterion=>key(decision.id,criterion.id)));
      const coveredCriteria=new Set(b.tasks.filter(task=>task.status!=='deleted' && task.planVersion===plan.version && !task.planNeedsUpdate)
        .flatMap(task=>(task.acceptanceScope??[]).flatMap(scope=>scope.criterionIds.map(criterionId=>key(scope.decisionId,criterionId)))));
      requireValue(requiredCriteria.every(criterion=>coveredCriteria.has(criterion)),
        'PLAN_COVERAGE_REQUIRED','Map every approved acceptance criterion to at least one current task before dispatching any plan-linked work');
      requireValue(t.decisionIds?.length, 'PLAN_DECISIONS_REQUIRED', 'This task is not linked to approved decisions');
      const decisions = new Map(plan.decisions.map(decision => [decision.id, decision]));
      const acceptanceCriteria = (t.acceptanceScope ?? []).flatMap(scope => {
        const decision=decisions.get(scope.decisionId);
        return scope.criterionIds.map(criterionId=>{
          const criterion=decision?.acceptance.find(candidate=>candidate.id===criterionId);
          requireValue(criterion,'PLAN_ACCEPTANCE_SCOPE_INVALID','A task acceptance criterion is missing from the active plan');
          return {decisionId:scope.decisionId,criterionId,text:criterion.text};
        });
      });
      requireValue(acceptanceCriteria.length>0,'PLAN_ACCEPTANCE_SCOPE_REQUIRED','This task has no frozen acceptance criteria; update its approved-plan scope first');
      let parentRun=null;
      if ((input.parentMemberId ?? 'lead') !== 'lead') {
        const parentMember=b.members.find(member=>member.id===(input.parentMemberId ?? 'lead'));
        parentRun=(b.runs??[]).find(run=>run.id===parentMember?.executionRunId && run.memberId===parentMember?.id &&
          run.scopeSnapshot?.planVersion===plan.version && ['dispatched','running'].includes(run.status));
        requireValue(parentRun,'PARENT_SCOPE_UNAVAILABLE','A nested task requires the exact active execution run that created its parent member');
      }
      const selected = t.decisionIds.map(id => decisions.get(id));
      const inheritedDecisions=parentRun
        ? [...new Map([...(parentRun.scopeSnapshot.inheritedDecisions??[]),...parentRun.scopeSnapshot.decisions].map(decision=>[decision.id,decision])).values()]
        : [];
      const inheritedDecisionIds=inheritedDecisions.map(decision=>decision.id);
      const inheritedAcceptanceCriteria=parentRun
        ? [...new Map([...(parentRun.scopeSnapshot.inheritedAcceptanceCriteria??[]),...parentRun.scopeSnapshot.acceptanceCriteria]
          .map(criterion=>[key(criterion.decisionId,criterion.criterionId),criterion])).values()]
        : [];
      if(parentRun){
        const allowedDecisions=new Set(parentRun.scopeSnapshot.decisionIds);
        const allowedCriteria=new Set(parentRun.scopeSnapshot.acceptanceCriteria
          .map(criterion=>key(criterion.decisionId,criterion.criterionId)));
        requireValue(t.decisionIds.every(id=>allowedDecisions.has(id)) &&
          acceptanceCriteria.every(criterion=>allowedCriteria.has(key(criterion.decisionId,criterion.criterionId))),
        'PLAN_SCOPE_EXPANSION','A nested task cannot add decisions or acceptance criteria outside its exact parent execution scope');
      }
      const inheritedConstraints=parentRun
        ? [...new Map([...(parentRun.scopeSnapshot.inheritedConstraints??[]),...parentRun.scopeSnapshot.decisions.flatMap(decision=>[
          ...decision.preserve.map(text=>({decisionId:decision.id,kind:'preserve',text})),
          ...decision.forbidden.map(text=>({decisionId:decision.id,kind:'forbidden',text})),
          ...(decision.rejected??[]).map(item=>({decisionId:decision.id,kind:'rejected',approach:item.approach,reason:item.reason}))
        ])].map(constraint=>[`${constraint.decisionId}:${constraint.kind}:${constraint.text??constraint.approach}:${constraint.reason??''}`,constraint])).values()]
        : selected.flatMap(decision=>[
          ...decision.preserve.map(text=>({decisionId:decision.id,kind:'preserve',text})),
          ...decision.forbidden.map(text=>({decisionId:decision.id,kind:'forbidden',text})),
          ...(decision.rejected??[]).map(item=>({decisionId:decision.id,kind:'rejected',approach:item.approach,reason:item.reason}))
        ]);
      scopeSnapshot = {title:t.title,description:t.description,planVersion:plan.version,taskRevision:t.revision,
        planTitle:plan.title,planSource:plan.source,planApprovalEvidence:plan.approvalEvidence,decisionIds:[...t.decisionIds],decisions:selected,
        acceptanceScope:structuredClone(t.acceptanceScope??[]),acceptanceCriteria,
        inheritedDecisionIds,inheritedDecisions,inheritedAcceptanceCriteria,inheritedConstraints};
    }
    requireValue(t.status === 'pending' && store.ready(b, t), 'TASK_BLOCKED', 'Execution needs a pending, unblocked task');
    b.runs ??= [];
    requireValue(!b.runs.some(r => r.taskId === t.id && !terminal.has(r.status)), 'RUN_ACTIVE', 'Task already has an active request');
    requireValue(b.runs.length < 500, 'RUN_LIMIT', 'Maximum 500 execution records');
    const run = { id: `run-${randomUUID()}`, taskId: t.id, revision: 1, status: 'requested',
      instructions: input.instructions ? text(input.instructions, 'instructions', 16384) : '',
      scopeSnapshot,
      parentMemberId: input.parentMemberId ?? 'lead', workflowId: input.workflowId ?? null, memberId: null, runtimeRef: null,
      runtimeKind: 'codex-native-via-lead', createdAt: stamp(), updatedAt: stamp(),
      result: null, artifacts: [], evidence: [{ at: stamp(), kind: 'execution-request', detail: 'Requested; this operation starts no agent' }] };
    requireValue(b.members.some(m => m.id === run.parentMemberId), 'MEMBER_NOT_FOUND', 'Parent member not found');
    if (run.workflowId) requireValue((b.workflows ?? []).some(w => w.id === run.workflowId && w.parentMemberId === run.parentMemberId), 'WORKFLOW_PARENT', 'Workflow group must belong to the actual agent parent');
    b.runs.push(run); store.event(b, 'execution_requested', `${run.id}: ${t.id}`);
  });
}
export function recordExecution(store, input) {
  return store.transact(input.boardId, b => {
    const run = b.runs?.find(r => r.id === input.runId);
    requireValue(run, 'RUN_NOT_FOUND', 'Execution request not found');
    requireValue(run.revision === input.expectedRevision, 'STALE_REVISION', 'Execution changed; refresh first');
    const t = b.tasks.find(t => t.id === run.taskId && t.status !== 'deleted');
    requireValue(t, 'TASK_NOT_FOUND', 'Execution task not found');
    requireValue(!terminal.has(run.status), 'RUN_TERMINAL', 'Execution already finished');
    const detail = text(input.evidence, 'evidence', 4000);
    let kind;
    switch (input.action) {
      case 'dispatched':
        requireValue(run.status === 'requested', 'INVALID_TRANSITION', 'Only a requested run can be dispatched');
        requireValue(t.status === 'pending' && store.ready(b, t), 'TASK_BLOCKED', 'Task no longer ready');
        run.runtimeRef = text(input.runtimeRef, 'runtimeRef', 300);
        const nativeMember = input.nativeId ? b.members.find(m => !m.historyOnly && m.nativeId === input.nativeId) : null;
        requireValue(!nativeMember?.runtimeRef || nativeMember.runtimeRef === run.runtimeRef, 'REFERENCE_CONFLICT', 'Do not assign another runtime path to an observed native member');
        if (nativeMember?.nativeTopology) requireValue(nativeMember.parentId === run.parentMemberId, 'PARENT_MISMATCH', 'Spawn receipt conflicts with the verified native parent');
        run.memberId = nativeMember?.id ?? `execution:${run.id}`;
        requireValue(nativeMember || b.members.length < 100, 'MEMBER_LIMIT', 'Maximum 100 members');
        const member = { ...nativeMember, ...observation(input), id: run.memberId, name: input.memberName ? text(input.memberName, 'memberName', 100) : 'Native execution worker',
          role: 'member', parentId: run.parentMemberId, source: 'reported', status: 'unknown',
          nativeId: input.nativeId ?? null, runtimeRef: run.runtimeRef, workflowId: run.workflowId, executionRunId:run.id,
          observedAt: stamp(), relation: nativeMember?.relation ?? 'lead-reported-spawn' };
        if (nativeMember) {member.source = nativeMember.source;member.nativeIdentity = nativeMember.nativeIdentity;Object.assign(nativeMember,member);}
        else b.members.push(member);
        t.status = 'in_progress'; t.ownerId = run.memberId; t.revision++; t.updatedAt = stamp();
        run.status = 'dispatched'; kind = 'lead-spawn-receipt'; break;
      case 'running':
        requireValue(run.status === 'dispatched', 'INVALID_TRANSITION', 'Spawn receipt required before worker start');
        run.status = 'running'; kind = 'worker-start-report'; break;
      case 'report_result':
        requireValue(run.status === 'running', 'INVALID_TRANSITION', 'Only a running worker can report a result');
        run.result = text(input.result, 'result', 16384);
        run.artifacts = (input.artifacts ?? []).map(p => {
          requireValue(typeof p === 'string' && !/^(?:[a-z]:|[\\/])/i.test(p) && !p.split(/[\\/]/).includes('..'), 'INVALID_ARGUMENT', 'Artifact references must be workspace-relative');
          return text(p, 'artifact', 500);
        });
        run.status = 'reported'; kind = 'worker-result-report'; break;
      case 'confirm':
        requireValue(run.status === 'reported', 'INVALID_TRANSITION', 'Worker report and parent collection required');
        requireValue(t.status === 'in_progress' && t.ownerId === run.memberId && store.ready(b, t), 'TASK_BLOCKED', 'Task changed or dependencies are incomplete');
        if (run.scopeSnapshot?.planVersion) {
          const plan=b.planVersions?.at(-1);
          requireValue(plan?.version===run.scopeSnapshot.planVersion && plan.status==='active' && t.planVersion===plan.version,
            'PLAN_REVISION_REQUIRED','The approved plan changed; do not accept a result against a stale plan snapshot');
          const expected=run.scopeSnapshot.acceptanceCriteria;
          const actual=input.acceptanceChecks ?? [];
          const actualKeys=actual.map(check=>key(check.decisionId,check.criterionId));
          const expectedKeys=expected.map(criterion=>key(criterion.decisionId,criterion.criterionId));
          requireValue(actual.length===expected.length && new Set(actualKeys).size===actualKeys.length &&
            expectedKeys.every(expectedKey=>actualKeys.includes(expectedKey)),
          'ACCEPTANCE_INCOMPLETE', 'Report a result for every frozen acceptance criterion');
          requireValue(actual.every(check=>check.status==='pass' && typeof check.evidence==='string' && check.evidence.trim()),
            'ACCEPTANCE_FAILED', 'Every decision needs passing evidence before completion');
          t.acceptanceResults=actual.map(check=>({decisionId:check.decisionId,criterionId:check.criterionId,status:check.status,evidence:text(check.evidence,'acceptance evidence',2000)}));
        }
        run.status = 'succeeded'; kind = 'lead-collected-result';
        t.status = 'completed'; t.revision++; t.updatedAt = stamp(); break;
      case 'fail':
        run.status = 'failed'; run.result = text(input.result || detail, 'result', 16384); kind = 'execution-failure-report';
        if (t.ownerId === run.memberId && t.status === 'in_progress') {
          t.status = 'pending'; t.ownerId = null; t.revision++; t.updatedAt = stamp();
        }
        break;
      default: requireValue(false, 'INVALID_ARGUMENT', 'Unknown execution action');
    }
    if (run.memberId) {
      const m = b.members.find(m => m.id === run.memberId);
      if (!m.nativeLifecycle) {
        m.status = run.status === 'running' ? 'working' : run.status === 'succeeded' ? 'completed' : run.status === 'failed' ? 'blocked' : 'unknown';
        m.observedAt = stamp();
      }
    }
    run.revision++; run.updatedAt = stamp(); run.evidence.push({ at: stamp(), kind, detail });
    store.event(b, 'execution_updated', `${run.id}: ${run.status}`);
  });
}
