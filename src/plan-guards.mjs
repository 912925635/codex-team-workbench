import { BoardError, requireValue, text } from './validation.mjs';

export const activeRun = run => !['succeeded','failed'].includes(run.status);
const key = (decision, criterion) => decision + '::' + criterion;

export function planConstraints(plan) {
  return plan.decisions.flatMap(decision => [
    ...decision.preserve.map(text => ({decisionId:decision.id,kind:'preserve',text})),
    ...decision.forbidden.map(text => ({decisionId:decision.id,kind:'forbidden',text})),
    ...(decision.rejected ?? []).map(item => ({decisionId:decision.id,kind:'rejected',...item}))
  ]);
}

export function requireCoverage(board, plan) {
  const covered = new Set();
  for (const task of board.tasks) {
    if (task.status === 'deleted' || task.planNeedsUpdate || task.planVersion !== plan.version) continue;
    for (const scope of task.acceptanceScope ?? []) {
      for (const id of scope.criterionIds) covered.add(key(scope.decisionId, id));
    }
  }
  for (const decision of plan.decisions) for (const criterion of decision.acceptance) {
    requireValue(covered.has(key(decision.id, criterion.id)), 'PLAN_COVERAGE_REQUIRED',
      '请先给验收点 ' + decision.id + '.' + criterion.id + ' 分配当前方案下的任务。');
  }
}

export function requireCurrentTask(board, task, snapshot = null) {
  const plan = board.planVersions?.at(-1);
  requireValue(plan || !board.planRequired, 'PLAN_REQUIRED', '请先登记已确认的方案。');
  if (!plan) return null;
  requireValue(plan.status === 'active' && task && task.status !== 'deleted' &&
    !task.planNeedsUpdate && task.planVersion === plan.version && task.acceptanceScope?.length &&
    (!snapshot || snapshot.planVersion === plan.version),
    'PLAN_REVISION_REQUIRED', '任务或请求不属于当前活动方案。请核对原文后重新关联任务。');
  requireCoverage(board, plan);
  return plan;
}

export function checkDispatch(board, run) {
  const task = board.tasks.find(t => t.id === run.taskId && t.status !== 'deleted');
  requireValue(task, 'TASK_NOT_FOUND', 'Execution task not found');
  const plan = requireCurrentTask(board, task, run.scopeSnapshot);
  if (!plan) return;
  requireValue(run.scopeSnapshot?.taskRevision === task.revision && task.status === 'pending' &&
    task.blockedBy.every(id => board.tasks.some(t => t.id === id && t.status === 'completed')),
    'STALE_REVISION', '请求对应的任务或依赖已变化，请重新核对。');
  if (run.parentMemberId !== 'lead') {
    const parent = board.members.find(m => m.id === run.parentMemberId && !m.historyOnly);
    const last = run.scopeSnapshot.ancestors?.at(-1);
    requireValue(last && parent?.executionRunId === last.runId && board.runs.some(r =>
      r.id === last.runId && r.memberId === parent.id && ['running','dispatched'].includes(r.status)),
    'PARENT_SCOPE_UNAVAILABLE', '原父任务已结束或执行范围不可核实。');
  }
}

export function checkContinuation(board, member, run, action = null) {
  if (!board.planRequired && !board.planVersions?.length) return;
  requireValue(run?.scopeSnapshot?.planVersion && !run.originBinding && run.id === member?.executionRunId &&
    run.memberId === member.id && run.runtimeRef === member.runtimeRef &&
    (!action || (run.id === action.continuationOfRunId && action.scopeSnapshot?.planVersion === run.scopeSnapshot.planVersion)),
    'PLAN_SCOPE_UNAVAILABLE', '无法核实原始执行范围，请重新派发。');
  const task = board.tasks.find(t => t.id === run.taskId);
  requireCurrentTask(board, task, run.scopeSnapshot);
  requireValue(board.runs.filter(r => r.taskId === task.id).at(-1)?.id === run.id &&
    (run.parentMemberId === 'lead' || run.scopeSnapshot.ancestors?.length),
    'PLAN_SCOPE_UNAVAILABLE', '原请求已被替代或缺少上级范围，请重新派发。');
}

// Persist an unsuccessful review separately from the completion transition.
// Malformed input and unauthorized operations still roll back normally.
export function reviewTransaction(store, id, operation) {
  let rejected = false;
  const board = store.transact(id, b => operation(b, (task, expected, checks, run = null) => {
    const results = checks ?? [];
    const keys = new Set(results.map(c => key(c.decisionId, c.criterionId)));
    requireValue(expected.length && results.length === expected.length && keys.size === results.length &&
      expected.every(c => keys.has(key(c.decisionId, c.criterionId))),
      'ACCEPTANCE_INCOMPLETE', '请逐项提交对应的验收结果。');
    const normalized = results.map(c => {
      requireValue(['pass','fail'].includes(c.status) && c.evidence?.trim(), 'ACCEPTANCE_FAILED', '验收依据不能为空。');
      return {...c, evidence:text(c.evidence, 'evidence', 2000), source:run ? 'execution' : 'lead-recorded'};
    });
    if (normalized.every(c => c.status === 'pass')) {
      task.acceptanceResults = normalized;
      if (run) run.acceptanceResults = normalized;
      return true;
    }
    rejected = true;
    task.acceptanceHistory ??= [];
    task.acceptanceHistory.push({planVersion:task.planVersion, taskRevision:task.revision, runId:run?.id ?? null,
      reviewedAt:new Date().toISOString(), results:normalized});
    store.event(b, 'acceptance_failed', task.id + ': ' + normalized.filter(c => c.status === 'fail')
      .map(c => c.decisionId + '.' + c.criterionId).join(', '));
    return false;
  }));
  if (rejected) throw new BoardError('ACCEPTANCE_FAILED', '未通过的验收结果已保存，任务尚未完成。');
  return board;
}
