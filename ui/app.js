(() => {
  const $ = id => document.getElementById(id);
  const bridge = new WorkbenchBridge();
  const state = { boards: [], archivedBoards: [], board: null, owner: 'all', status: 'all', busy: false, refreshing: false, activeTask: null, detailRunId: null };
  let launchBoardId = null, userSelectedBoard = false, selectionRevision = 0;
  const statusNames = { pending: '待领取', in_progress: '进行中', completed: '已完成', blocked: '等待依赖' };
  const runNames = { requested: '等待主代理接单', dispatched: '已登记真实启动回执', running: '执行中（代理上报）', reported: '结果已回传，待主代理核验', succeeded: '主代理已核验完成', failed: '执行失败' };
  const memberStates = { unknown: '状态未知', working: '上报：工作中', idle: '上报：空闲', completed: '上报：已完成', blocked: '上报：受阻', start_observed: '最近观察：开始', stop_observed: '最近观察：停止', end_observed: '最近观察：会话结束', interrupt_observed: '最近观察：中断', session_observed: '最近观察：会话打开' };
  const sourceNames = { manual: '手动记录', reported: '成员上报', hook: '生命周期观察' };
  const el = (tag, className, value) => {
    const node = document.createElement(tag); if (className) node.className = className;
    if (value !== undefined) node.textContent = value; return node;
  };
  const btn = (label, action, className = '') => { const b = el('button', className, label); b.type = 'button'; b.onclick = action; return b; };
  const browser = new WorkbenchBrowser({ bridge, getBoard: () => state.board, openTask: (id, runId) => openDetail(id, runId), runNames, onSnapshot: apply });
  const time = stamp => new Date(stamp).toLocaleString('zh-CN', { hour12: false });
  function showError(error) { $('error').hidden = false; $('error').textContent = error.message; }
  function clearError() { $('error').hidden = true; }
  function showNotice(message) {
    const notice = $('notice');
    if (notice.textContent !== message) notice.textContent = message;
    notice.hidden = !message;
  }
  function boardNotice(board) {
    if (!board) return '';
    const pending = board.syncInitialization?.requested;
    if (!board.rootSessionId) return pending ? '已保存自动同步设置。点「关联会话标识」填写主会话 ID 后即可继续。' : '';
    const automatic = board.nativeHistorySync?.enabled && board.nativeHistorySync.rootThreadId === board.rootSessionId;
    if ((pending || automatic) && state.nativeAutoHistory?.available === false) {
      return `已保存自动同步设置，暂时无法读取对话。${state.nativeAutoHistory.reason || '可稍后刷新。'}`;
    }
    if (state.nativeEvents?.state === 'error-reading-local-hook-journal') return '读取子代理活动失败。点「刷新」重试。';

    let latest = null, failure = null;
    function activity(stamp, message) {
      const at = Date.parse(stamp);
      if (!Number.isFinite(at) || (latest && at < latest.at)) return;
      latest = { at, message };
    }
    for (const member of board.members) {
      if (member.id === 'lead' || member.historyOnly) continue;
      const event = member.nativeLifecycle;
      if (event?.event === 'SubagentStart' || event?.event === 'PreModelRequest') {
        activity(event.observedAt, `${member.name} 开始处理任务。`);
      } else if (event?.event === 'SubagentStop') {
        activity(event.observedAt, `${member.name} 已结束这一轮对话。`);
      }
      const read = member.nativeHistoryRead;
      if (!read || (read.rootThreadId && read.rootThreadId !== board.rootSessionId)) continue;
      if (read.status === 'succeeded') {
        activity(read.readAt, `${member.name} 的对话已同步，可在成员详情中查看。`);
      } else if (read.status === 'failed' && (!failure || Date.parse(read.attemptedAt) > failure.at)) {
        failure = {at: Date.parse(read.attemptedAt), message: `${member.name} 的对话同步失败。${read.reason || '打开成员详情查看读取结果。'}`};
      }
    }
    if (failure) return failure.message;
    if (!latest || Date.now() - latest.at > 120000) return '';
    return `${new Date(latest.at).toLocaleTimeString('zh-CN', {hour12:false})} · ${latest.message}`;
  }
  function apply(result) {
    if (result.board && state.board?.id === result.board.id && state.board.revision > result.board.revision) return;
    const sameBoard = result.board && result.board.id === state.board?.id;
    state.nativeEvents = result.nativeEvents ?? (sameBoard ? state.nativeEvents : null);
    state.nativeAutoHistory = result.nativeAutoHistory ?? (sameBoard ? state.nativeAutoHistory : null);
    state.boards = result.boards ?? state.boards;
    state.archivedBoards = result.archivedBoards ?? state.archivedBoards;
    state.board = result.board ?? null;
    render();
  }
  async function call(name, args) {
    clearError();
    const selecting = ['team_panel', 'team_create_board', 'team_archive_board'].includes(name);
    if (selecting) { userSelectedBoard = true; launchBoardId = null; selectionRevision++; }
    const selection = selectionRevision;
    const result = await bridge.call(name, args);
    if (selection === selectionRevision) {
      if (selecting) selectionRevision++;
      apply(result);
    }
    return result;
  }
  const savedFingerprint = () => JSON.stringify({boards:state.boards,archivedBoards:state.archivedBoards,board:state.board},(key,value)=>['stale','runtimeFresh'].includes(key)?undefined:value);
  async function refresh({manual=false}={}) {
    if (state.refreshing) return;
    if (state.busy || !bridge.ready) { if(manual)$('refresh-status').textContent=state.busy?'正在保存，请稍后刷新':'未连接，无法刷新'; return; }
    state.refreshing=true; $('refresh').disabled=true;
    if(manual)$('refresh-status').textContent='正在刷新已保存数据…';
    const before=savedFingerprint();
    try {
      const boardId = launchBoardId ?? state.board?.id;
      await call('team_snapshot', boardId ? {boardId} : {});
      const node=$('node-detail').open ? await browser.load(false) : null;
      if(node?.error)throw node.error;
      if(manual)$('refresh-status').textContent=`${before!==savedFingerprint() || node?.changed ? '已刷新 · 数据已更新' : '已刷新 · 数据未变化'} · ${new Date().toLocaleTimeString('zh-CN',{hour12:false})}`;
    } catch(e) { showError(e); if(manual)$('refresh-status').textContent=`刷新失败：${e.message}`; }
    finally {state.refreshing=false; $('refresh').disabled=false;}
  }
  function restoreLaunchBoard(boardId) {
    if (userSelectedBoard || typeof boardId !== 'string' || !boardId || launchBoardId === boardId) return;
    launchBoardId = boardId;
    const selection = ++selectionRevision;
    if (bridge.ready && bridge.capabilities.serverTools) {
      void call('team_snapshot', {boardId}).catch(error => { if (selection === selectionRevision) showError(error); });
    }
  }
  bridge.onInput = args => restoreLaunchBoard(args?.boardId);
  bridge.onResult = result => {
    const data = result?.structuredContent;
    if (userSelectedBoard || result?.isError || !data?.boards) return;
    if (launchBoardId && data.board?.id !== launchBoardId) return;
    if (data.board) {
      restoreLaunchBoard(data.board.id);
      if (state.archivedBoards.some(b => b.id === data.board.id && b.revision >= data.board.revision)) return;
    } else if (state.board) return;
    apply(data);
  };
  let context = {};
  bridge.onContext = next => {
    context = { ...context, ...next };
    document.documentElement.dataset.theme = context.theme ?? 'light';
    for (const [key, value] of Object.entries(context.styles?.variables ?? {}))
      if (key.startsWith('--') && typeof value === 'string') document.documentElement.style.setProperty(key, value);
    for (const [side, value] of Object.entries(context.safeAreaInsets ?? {}))
      if (['top', 'right', 'bottom', 'left'].includes(side) && Number.isFinite(value)) document.documentElement.style.setProperty(`--safe-${side}`, `${value}px`);
  };
  function render() {
    const b = state.board;
    const selected = b?.id ?? '';
    $('board-select').replaceChildren(new Option('选择工作台', ''));
    for (const board of state.boards) $('board-select').append(new Option(board.title, board.id));
    $('board-select').value = selected;
    $('archived-boards').textContent = `已归档工作台（${state.archivedBoards.length}）`;
    $('welcome').hidden = !!b;
    $('workspace').hidden = !b;
    $('welcome-create').textContent = state.boards.length ? '创建新工作台 ↗' : '创建第一个工作台 ↗';
    showNotice(boardNotice(b));
    if (!b) return;
    $('board-title').textContent = b.title;
    const identity=b.members.find(m=>m.id==='lead')?.nativeIdentity;
    const identitySource=({'user-supplied':'用户提供','public-thread-read':'公开会话读取转报','public-subagent-activity':'公开代理活动转报','host-env':'宿主环境标识','host-spawn-receipt':'宿主启动回执'})[identity?.source] ?? '历史或手动记录';
    $('board-meta').textContent = b.rootSessionId ? `已关联：${b.rootSessionId} · 来源：${identitySource}（未独立认证）` : '尚未关联原生会话 · 成员与任务可独立记录';
    $('bind-session').textContent = b.rootSessionId ? '修改会话绑定' : '关联会话标识';
    const automatic=b.nativeHistorySync?.enabled && b.nativeHistorySync.rootThreadId===b.rootSessionId;
    const pending=!!b.syncInitialization?.requested;
    $('auto-history').textContent=`自动同步对话：${automatic?(state.nativeAutoHistory?.available?'开':'已启用·不可用'):pending?(b.rootSessionId?'待接入':'待关联'):'关'}`;
    $('auto-history').disabled=false;
    $('auto-history').setAttribute('aria-pressed', String(Boolean(automatic)));
    $('auto-history').setAttribute('data-sync-state', automatic ? (state.nativeAutoHistory?.available ? 'enabled' : 'unavailable') : pending ? 'pending' : 'disabled');
    $('auto-history').title=!b.rootSessionId?'可先保存自动同步选择，取得当前主会话标识后完成关联。':state.nativeAutoHistory?.available?'启用后由插件后台按回合停止事件直接同步，无需主代理回读。':`可先保存选择，等待读取条件就绪。${state.nativeAutoHistory?.reason ?? ''}`;
    $('stat-total').textContent = b.tasks.length;
    $('stat-active').textContent = b.tasks.filter(t => t.status === 'in_progress').length;
    $('stat-done').textContent = b.tasks.filter(t => t.status === 'completed').length;
    const completed = b.tasks.filter(t => t.status === 'completed').length;
    const completion = b.tasks.length ? Math.round(completed / b.tasks.length * 100) : 0;
    $('completion-meter').max = b.tasks.length || 1; $('completion-meter').value = completed;
    $('completion-meter').setAttribute('aria-valuetext', `${completed} / ${b.tasks.length} · ${completion}%`);
    $('completion-label').textContent = `${completed} / ${b.tasks.length} · ${completion}%`;
    $('stat-blocked').textContent = b.tasks.filter(t => !t.ready && t.status !== 'completed').length;
    $('task-count').textContent = `${b.tasks.length} 项`;
    $('member-count').textContent = `${b.members.length} 位 · ${(b.workflows ?? []).length} 个工作流`;
    $('sync-state').textContent = `本地持久化 · 修订 ${b.revision} · ${time(b.updatedAt)}`;
    const currentPlan=b.planVersions?.at(-1);
    const taskBlocked=(b.planRequired&&!currentPlan)||(currentPlan&&currentPlan.status!=='active');
    $('new-task').disabled=Boolean(taskBlocked);
    $('new-task').title=taskBlocked?'先登记或修订已批准方案，再添加任务':'';
    renderPlan(b);
    const filters = [btn('全部', () => { state.owner = 'all'; render(); }, `chip ${state.owner === 'all' ? 'selected' : ''}`)];
    for (const m of b.members) filters.push(btn(m.name, () => { state.owner = m.id; render(); }, `chip ${state.owner === m.id ? 'selected' : ''}`));
    filters.push(btn('未分配', () => { state.owner = 'unassigned'; render(); }, `chip ${state.owner === 'unassigned' ? 'selected' : ''}`));
    $('owner-filters').replaceChildren(...filters);
    renderTasks(); renderMap();
    $('activity-count').textContent = `· ${b.events.length}`;
    const activityKinds = {task_created:'新任务',task_updated:'任务更新',member_report:'成员记录',workflow_report:'工作流',execution_requested:'执行请求',execution_updated:'执行记录',session_bound:'会话绑定',identity_resolution:'身份关联'};
    const activityKey = e => JSON.stringify([e.at, e.kind, e.detail]);
    const sameActivityBoard = state.activityBoardId === b.id;
    const previousEvents = sameActivityBoard ? state.activityKeys : null;
    const activity = b.events.slice(-15).reverse();
    $('activity-list').replaceChildren(...activity.map(e => {
      const arrived = previousEvents && !previousEvents.has(activityKey(e));
      const row = el('li', `activity-card${arrived ? ' activity-new' : ''}`);
      row.setAttribute('data-event-kind', e.kind ?? 'record');
      const meta = el('div', 'activity-meta');
      meta.append(el('span', 'activity-kind', activityKinds[e.kind] ?? '记录'), el('time', '', time(e.at)));
      row.append(meta, el('span', 'activity-detail', e.detail)); return row;
    }));
    if (!activity.length) $('activity-list').append(el('li', 'activity-empty', '暂无动态，任务与成员的变更会显示在这里。'));
    state.activityBoardId = b.id; state.activityKeys = new Set(activity.map(activityKey));
    if ($('task-detail').open && state.activeTask) renderDetail(state.activeTask);
  }
  function renderTasks() {
    const b = state.board;
    const tasks = b.tasks.filter(t => (state.owner === 'all' || (state.owner === 'unassigned' ? !t.ownerId : t.ownerId === state.owner))
      && (state.status === 'all' || (state.status === 'blocked' ? !t.ready && t.status !== 'completed' : t.status === state.status)));
    if (!tasks.length) { $('task-list').replaceChildren(el('div', 'empty-list', b.tasks.length ? '没有符合筛选条件的任务' : '还没有任务。添加第一项，让分工有迹可循。')); return; }
    $('task-list').replaceChildren(...tasks.map(t => {
      const row = btn('', () => openDetail(t.id), 'task-row');
      row.setAttribute('aria-label', `${t.title}，${!t.ready && t.status !== 'completed' ? '等待依赖' : statusNames[t.status]}`);
      const info = el('div', 'task-info'); info.append(el('span', 'task-title', t.title));
      const latestRun = (b.runs ?? []).filter(r => r.taskId === t.id).at(-1);
      info.append(el('span', 'task-subtitle', `${t.id}　${t.blockedBy.length ? `依赖 ${t.blockedBy.join('、')}` : '无前置依赖'}　·　r${t.revision}${latestRun ? ` · ${runNames[latestRun.status]}` : ''}`));
      row.append(el('span', `task-indicator ${t.status}`, t.status === 'completed' ? '✓' : ''), info,
        el('span', 'task-owner', b.members.find(m => m.id === t.ownerId)?.name ?? '未分配'),
        el('span', `badge ${!t.ready && t.status !== 'completed' ? 'blocked' : t.status}`, !t.ready && t.status !== 'completed' ? '等待依赖' : statusNames[t.status]), el('span', 'row-arrow', '›'));
      return row;
    }));
  }
  function renderMap() {
    browser.renderMap();
  }
  function inputField(form, label, name, { value = '', type = 'input', required = false, hint, options, maxLength = 200 } = {}) {
    const id = `field-${name}`;
    const title = el('label', '', label); title.htmlFor = id;
    const field = el(type); field.name = name; field.id = id; field.required = required;
    if (type === 'select') for (const [v, title] of options) field.append(new Option(title, v));
    else { field.maxLength = maxLength; if (type === 'input') field.type = 'text'; }
    field.value = type === 'select' && value === '' && !options.some(([v]) => v === '') ? options[0]?.[0] ?? '' : value;
    form.append(title, field); if (hint) form.append(el('small', '', hint));
    return field;
  }
  function dependenciesField(container, excludeId, current = []) {
    container.append(el('label', '', '前置依赖（可多选）'));
    const list = el('div', 'checklist');
    const tasks = state.board.tasks.filter(t => t.id !== excludeId);
    if (!tasks.length) list.append(el('small', '', '暂无其他任务'));
    for (const t of tasks) {
      const label = el('label'), checkbox = el('input'); checkbox.type = 'checkbox'; checkbox.name = 'dependencies'; checkbox.value = t.id; checkbox.checked = current.includes(t.id);
      label.append(checkbox, el('span', '', `${t.id} · ${t.title}`)); list.append(label);
    }
    container.append(list);
  }
  function editor(title, build, save) {
    $('task-detail').close();
    $('editor-title').textContent = title; $('editor-fields').replaceChildren(); $('form-error').hidden = true;
    build($('editor-fields'));
    $('editor-form').onsubmit = async e => {
      e.preventDefault(); if (state.busy) return;
      state.busy = true; $('submit-editor').disabled = true; $('form-error').hidden = true;
      try { if (await save(new FormData($('editor-form'))) !== false) $('editor').close(); }
      catch (error) { $('form-error').textContent = error.message; $('form-error').hidden = false; }
      finally { state.busy = false; $('submit-editor').disabled = false; }
    };
    $('editor').showModal();
  }
  function newBoard() {
    editor('创建工作台', form => {
      inputField(form, '工作台名称', 'title', { required: true, hint: '这里创建任务空间，不会启动新的代理或会话。' });
      inputField(form, '当前会话标识（可选）', 'sessionId', {maxLength:36,hint:'可填写准确的会话 UUID；留空时，主代理登记真实身份后自动关联，不会猜测最近的聊天。'});
      const planRow=el('label'),planChoice=el('input');planChoice.type='checkbox';planChoice.name='planRequired';planChoice.checked=true;
      planRow.append(planChoice,el('span','','先登记已收敛方案，再添加或执行任务'));form.append(planRow);
      const row=el('label'),choice=el('input');choice.type='checkbox';choice.name='automaticHistory';choice.checked=true;
      row.append(choice,el('span','','自动同步本工作台子代理的可见对话'));form.append(row);
      form.append(el('small','','关联后在子代理回合停止时自动保存一页可见文本，不保存推理或工具正文。取消勾选则仅创建任务空间。'));
    }, async data => {
      state.owner = 'all'; state.status = 'all'; $('status-filter').value = 'all';
      const args={title:data.get('title'),planRequired:data.get('planRequired')==='on'},sessionId=String(data.get('sessionId')??'').trim();
      if(sessionId)Object.assign(args,{sessionId,nativeIdSource:'user-supplied',evidence:'Exact originating conversation UUID supplied in the creation form'});
      if(data.get('automaticHistory')==='on')Object.assign(args,{automaticHistory:true,confirmed:true});
      await call('team_create_board',args);
    });
  }
  function planScopeFields(container, plan, currentScope = []) {
    container.append(el('small','', '勾选本任务实际负责的已批准验收点。决策原文、保留项、禁止项及被否决做法的理由会随请求一并冻结。'));
    const selected = new Set(currentScope.flatMap(scope => scope.criterionIds.map(id => JSON.stringify([scope.decisionId,id]))));
    for (const decision of plan.decisions) {
      const group=el('fieldset','plan-scope');
      group.append(el('legend','',decision.id+' · '+decision.instruction));
      if(decision.preserve.length)group.append(el('p','','必须保留：'+decision.preserve.join('；')));
      if(decision.forbidden.length)group.append(el('p','','禁止操作：'+decision.forbidden.join('；')));
      if((decision.rejected??[]).length)group.append(el('p','','已否决及原因：'+decision.rejected.map(item=>item.approach+'（'+item.reason+'）').join('；')));
      for(const criterion of decision.acceptance){
        const label=el('label'),box=el('input');box.type='checkbox';box.name='acceptanceRefs';
        box.value=JSON.stringify([decision.id,criterion.id]);box.checked=selected.has(box.value);
        label.append(box,el('span','',criterion.id+' · '+criterion.text));group.append(label);
      }
      container.append(group);
    }
  }
  function readPlanScope(data) {
    const byDecision=new Map();
    for(const value of data.getAll('acceptanceRefs')){
      const [decisionId,criterionId]=JSON.parse(value);
      if(!byDecision.has(decisionId))byDecision.set(decisionId,[]);
      byDecision.get(decisionId).push(criterionId);
    }
    const acceptanceScope=[...byDecision].map(([decisionId,criterionIds])=>({decisionId,criterionIds}));
    return {decisionIds:acceptanceScope.map(scope=>scope.decisionId),acceptanceScope};
  }
  function taskAcceptanceCriteria(board, task) {
    const plan=(board.planVersions??[]).find(item=>item.version===task.planVersion);
    return (task.acceptanceScope??[]).flatMap(scope=>scope.criterionIds.map(criterionId=>{
      const decision=plan?.decisions.find(item=>item.id===scope.decisionId);
      const criterion=decision?.acceptance.find(item=>item.id===criterionId);
      return criterion?{decisionId:scope.decisionId,criterionId,text:criterion.text}:null;
    }).filter(Boolean));
  }
  function editPlan(board, previous) {
    const decisions = [];
    editor(previous ? '修订方案' : '登记已收敛方案', form => {
      inputField(form,'方案名称','title',{required:true,value:previous?.title ?? board.title});
      inputField(form,'来源、位置与版本','source',{type:'textarea',maxLength:4000,required:true,value:previous?.source ?? ''});
      inputField(form,'已确认的方案原文','approvedText',{type:'textarea',maxLength:65536,required:true,
        value:previous?.approvedText ?? '',hint:'粘贴完整原文，包括操作范围、例外和保留项。下方每条决定必须能在原文中逐字找到。'});
      inputField(form,'确认依据','approvalEvidence',{type:'textarea',required:true,maxLength:4000});
      if(previous) inputField(form,'本次批准了哪些变化','changeSummary',{type:'textarea',required:true,maxLength:4000,
        hint:'保存后会保留原版本，旧任务需重新核对和关联，待处理的旧续接请求将失效。'});
      const groups = el('div');
      let serial = 0;
      function addDecision(d = {}) {
        const group = el('fieldset','plan-scope'), prefix = 'd' + (++serial);
        const item = {prefix, removed:false, rows:{}};
        decisions.push(item);
        group.append(el('legend','','决定 ' + serial));
        inputField(group,'决定编号',prefix+'id',{value:d.id ?? 'D'+serial,required:true,maxLength:32,
          hint:'用大写字母开头，可含大写字母、数字、下划线和短横线。修订时保留原编号。'});
        inputField(group,'决定原文',prefix+'instruction',{type:'textarea',required:true,maxLength:16384,value:d.instruction ?? ''});
        function rows(kind,label,fields) {
          const list = el('div'), records = item.rows[kind] = [];
          function add(value = {}) {
            const row = el('div','plan-entry'), name = prefix+kind+records.length;
            const ref = {name,removed:false,fields};
            records.push(ref);
            for (const [key,caption] of fields) {
              const id = key === 'id';
              inputField(row,caption,name+key,{type:id?'input':'textarea',maxLength:id?32:2000,
                required:true,value:value[key] ?? (id ? 'C'+records.length : '')});
            }
            row.append(btn('移除此项',()=>{ref.removed=true;row.remove();}));
            list.append(row);
          }
          for (const value of d[kind] ?? []) add(typeof value === 'string'?{text:value}:value);
          if(kind === 'acceptance' && !records.length) add();
          group.append(list,btn('＋ '+label,()=>add()));
        }
        rows('preserve','保留项',[['text','必须保留']]);
        rows('forbidden','禁止项',[['text','禁止操作']]);
        rows('rejected','否决记录',[['approach','已否决做法'],['reason','否决原因']]);
        rows('acceptance','验收点',[['id','验收编号'],['text','可核对的验收标准']]);
        group.append(btn('移除本条决定',()=>{item.removed=true;group.remove();}));
        groups.append(group);
      }
      for(const d of previous?.decisions ?? [{}]) addDecision(d);
      form.append(groups,btn('＋ 添加决定',()=>addDecision()));
      confirmField(form,'我已核对完整原文、保留项、否决理由和验收点，确认与已定方案一致');
    }, data => {
      if(data.get('confirmed')!=='on') throw new Error('请先核对并确认方案。');
      const entries = decisions.filter(item=>!item.removed).map(({prefix,rows})=>{
        const decision = {id:data.get(prefix+'id'),instruction:data.get(prefix+'instruction')};
        for(const [kind,records] of Object.entries(rows)) {
          decision[kind] = records.filter(row=>!row.removed).map(({name,fields})=>{
            const value = Object.fromEntries(fields.map(([key])=>[key,data.get(name+key)]));
            return fields.length === 1 ? value.text : value;
          });
        }
        return decision;
      });
      if(!entries.length || entries.some(d=>!d.acceptance.length)) throw new Error('请至少登记一条决定，并为每条决定填写验收点。');
      return call('team_set_plan',{boardId:board.id,expectedRevision:board.revision,expectedPlanVersion:previous?.version ?? 0,
        title:data.get('title'),source:data.get('source'),approvedText:data.get('approvedText'),approvalEvidence:data.get('approvalEvidence'),
        confirmed:true,decisions:entries,...(previous?{changeSummary:data.get('changeSummary')}:{})});
    });
  }
  function finalizePlan(board,plan) {
    editor('验收整个方案',form=>{
      for (const task of board.tasks.filter(t=>t.planVersion === plan.version)) {
        form.append(el('strong','',task.title));
        for(const check of task.acceptanceResults ?? []) form.append(el('p','',check.decisionId+'.'+check.criterionId+' · '+check.evidence));
      }
      inputField(form,'整体验收依据','evidence',{type:'textarea',maxLength:4000,required:true});
      confirmField(form,'我已对照原文逐项核对成果及所有保留要求');
    },data=>{
      if(data.get('confirmed')!=='on') throw new Error('请先确认核对结果。');
      return call('team_finalize_plan',{boardId:board.id,expectedRevision:board.revision,expectedPlanVersion:plan.version,
        confirmed:true,evidence:data.get('evidence')});
    });
  }
  function renderPlan(board) {
    const plan=board.planVersions?.at(-1),content=$('plan-content');
    content.replaceChildren();
    content.append(btn(plan?'修订方案':'登记已收敛方案',()=>editPlan(board,plan)));
    const status={active:'当前方案',accepted:'已验收',superseded:'已被新版本替代'};
    if(!plan){
      $('plan-status').textContent='未登记';
      content.append(el('p','plan-empty',board.planRequired
        ?'此工作台要求先登记已收敛方案，之后才能添加或执行任务。请根据对话中已经确认的内容登记，不要从任务标题或模型概括中反推决定。'
        :'当前没有登记已收敛方案。开始拆任务前，请先根据对话中已确认的内容登记方案；插件不会从任务标题或模型概括中反推决定。'));
      return;
    }
    $('plan-status').textContent='v'+plan.version+' · '+(status[plan.status]??plan.status);
    content.append(el('p','plan-empty',plan.title+' · 来源：'+plan.source+' · 批准依据：'+plan.approvalEvidence+(plan.changeSummary?' · 本次修订：'+plan.changeSummary:'')));
    const source=el('details','plan-history');
    source.append(el('summary','','查看已确认原文'),el('p','plan-verbatim',plan.approvedText ?? '旧版本未单独保存方案原文，请核对来源。'));
    content.append(source);
    let ready = true;
    for(const decision of plan.decisions){
      const card=el('article','plan-decision');
      card.append(el('h3','',decision.id+' · 已批准决定'),el('p','',decision.instruction));
      const rules=(label,values)=>{card.append(el('span','plan-rule-label',label));card.append(el('p','',values.length?values.join('；'):'无'));};
      rules('必须保留',decision.preserve);rules('禁止操作',decision.forbidden);
      rules('已否决做法及原因',(decision.rejected??[]).map(item=>item.approach+'；原因：'+item.reason));
      card.append(el('span','plan-rule-label','验收点'));
      for(const criterion of decision.acceptance){
        const linked=board.tasks.filter(task=>task.planVersion===plan.version&&
          task.acceptanceScope?.some(scope=>scope.decisionId===decision.id&&scope.criterionIds.includes(criterion.id)));
        const passed=linked.length>0&&linked.every(task=>task.status==='completed'&&
          task.acceptanceResults?.some(result=>result.decisionId===decision.id&&result.criterionId===criterion.id&&result.status==='pass'));
        if(!passed) ready=false;
        const stateText=linked.length===0?'尚未分派':passed?'已通过 · '+linked.map(task=>task.id).join('、'):'待完成 · '+linked.map(task=>task.id).join('、');
        const row=el('div','plan-criterion');row.append(el('strong','',criterion.id),el('span','',criterion.text),el('span','plan-coverage',stateText));card.append(row);
      }
      content.append(card);
    }
    if (plan.status==='active') {
      const finish=btn('验收整个方案',()=>finalizePlan(board,plan));
      finish.disabled=!ready;
      if(!ready) finish.title='所有验收点通过后才能验收整个方案';
      content.append(finish);
    } else if(plan.acceptanceEvidence) content.append(el('p','plan-coverage','整体验收依据：'+plan.acceptanceEvidence));
    const older=(board.planVersions??[]).slice(0,-1);
    if(older.length){
      const history=el('details','plan-history');history.append(el('summary','','方案版本历史（'+older.length+'）'));
      for(const previous of [...older].reverse()){
        const entry=el('details','plan-history');
        entry.append(el('summary','','v'+previous.version+' · '+previous.title+' · '+(previous.changeSummary??previous.source)),
          el('p','plan-verbatim',previous.approvedText ?? previous.decisions.map(d=>d.instruction).join('\n')));
        if(previous.acceptanceEvidence)entry.append(el('p','','整体验收依据：'+previous.acceptanceEvidence));
        history.append(entry);
      }
      content.append(history);
    }
  }
  function newTask() {
    const boardId = state.board.id;
    const plan=state.board.planVersions?.at(-1);
    editor('新建任务', form => {
      inputField(form, '任务标题', 'title', { required: true });
      inputField(form, '本任务具体操作与范围', 'description', { type: 'textarea', required:plan?.status==='active', maxLength: 16384,
        hint:plan?.status==='active'?'写清本项实际执行边界；完整已批准决定显示在下方并随请求冻结。':'说明本任务的具体操作。' });
      if(plan?.status==='active')planScopeFields(form,plan);
      else if(plan)form.append(el('p','error','当前方案已验收。需要新增工作时，先登记经确认的新方案版本。'));
      dependenciesField(form);
    }, data => {
      const args={boardId,title:data.get('title'),description:data.get('description'),blockedBy:data.getAll('dependencies')};
      if(plan?.status==='active')Object.assign(args,readPlanScope(data),{expectedPlanVersion:plan.version});
      return call('team_create_task',args);
    });
  }
  function newMember() {
    const b = state.board;
    editor('记录协作成员', form => {
      form.append(el('small', '', '记录成员用于任务分工，不会生成或唤醒代理。状态显示为“成员上报”。'));
      inputField(form, '成员标识', 'memberId', { required: true, hint: '例如 reviewer；分工时用此标识。' });
      inputField(form, '显示名称', 'name', { required: true, maxLength: 100 });
      inputField(form, '上级成员', 'parentId', { type: 'select', options: b.members.map(m => [m.id, m.name]) });
      inputField(form, '上报状态', 'status', { type: 'select', options: ['unknown', 'working', 'idle', 'completed', 'blocked'].map(s => [s, memberStates[s]]) });
      inputField(form, '原生代理标识（可选）', 'nativeId', { hint: '仅记录你明确提供的标识，不验证原生关联。' });
    }, data => {
      const args = { boardId: b.id, memberId: data.get('memberId'), name: data.get('name'), parentId: data.get('parentId'), status: data.get('status') };
      if (data.get('nativeId')) args.nativeId = data.get('nativeId');
      return call('team_report_member', args);
    });
  }
  function confirmField(form, label) {
    const row = el('label'), field = el('input'); field.type='checkbox'; field.name='confirmed'; field.required=true;
    row.append(field, el('span','',label)); form.append(row);
  }
  function bindSession() {
    const b = state.board;
    editor(b.rootSessionId ? '修改会话绑定' : '关联会话标识', form => {
      const field = inputField(form, '完整会话 UUID（36 位）', 'sessionId', { required: true, value: b.rootSessionId ?? '', hint: '绑定错误可以修改。请从原聊天明确取得完整 UUID，不能根据短编号猜测。下一步会显示旧、新绑定及影响。' });
      field.pattern='[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'; field.minLength=36; field.maxLength=36;
    }, data => {
      const sessionId=String(data.get('sessionId') ?? '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)) throw new Error('请填写完整的 36 位 UUID，不能使用短编号。');
      if (sessionId===b.rootSessionId) return;
      editor('确认修改会话绑定', form => {
        form.append(el('p','',`旧绑定：${b.rootSessionId ?? '未绑定'}\n新绑定：${sessionId}`),el('p','notice',`保留 ${b.tasks.length} 项任务和全部执行记录。旧成员、执行和快照仍标记原来源，不能作为新会话的成员或同步记录；不会启动或停止代理。`));
        confirmField(form,'我已核对新、旧会话 ID，并确认以上影响');
      }, confirmation => {
        if (confirmation.get('confirmed')!=='on') throw new Error('请先确认绑定变更及历史隔离范围。');
        return call('team_bind_session',{boardId:b.id,sessionId,expectedRevision:b.revision,...(b.rootSessionId?{previousSessionId:b.rootSessionId,confirmRebind:true}:{}),nativeIdSource:'user-supplied',evidence:'User confirmed the displayed old/new conversation UUID and preservation/isolation of previous execution history in the panel'});
      });
      return false;
    });
  }
  function archiveBoard() {
    const b=state.board;
    editor('归档工作台（可恢复）',form=>{
      form.append(el('p','',`工作台：${b.title}\n${b.id}`),el('p','notice',`归档后从活动列表隐藏。${b.tasks.length} 项任务、${b.members.length} 位成员及全部历史仍保留；不会删除项目文件、停止代理或删除聊天。可从“已归档工作台”恢复。`));
      confirmField(form,'确认归档此工作台并保留所有数据');
    },data=>{if(data.get('confirmed')!=='on')throw new Error('请先确认归档范围。');return call('team_archive_board',{boardId:b.id,expectedRevision:b.revision,action:'archive',confirmed:true});});
  }
  function archivedBoards() {
    if (!state.archivedBoards.length) { showError(new Error('暂无已归档工作台。')); return; }
    editor('恢复已归档工作台',form=>{
      inputField(form,'工作台','boardId',{type:'select',options:state.archivedBoards.map(b=>[b.id,b.title])});
      form.append(el('p','notice','恢复仅重新显示工作台，保留原任务、成员、会话绑定与执行历史。'));
      confirmField(form,'确认恢复所选工作台');
    },data=>{if(data.get('confirmed')!=='on')throw new Error('请先确认恢复。');const b=state.archivedBoards.find(b=>b.id===data.get('boardId'));if(!b)throw new Error('工作台已变化，请刷新。');return call('team_archive_board',{boardId:b.id,expectedRevision:b.revision,action:'restore',confirmed:true});});
  }
  function automaticHistory() {
    const b=state.board;if(!b)return;
    if(!b.rootSessionId || b.syncInitialization?.requested){
      const pending=!!b.syncInitialization?.requested;
      editor('关联并启用自动同步',form=>{
        const field=inputField(form,'当前主会话 UUID（可选）','sessionId',{value:b.rootSessionId??b.members.find(m=>m.id==='lead')?.nativeId??'',maxLength:36,hint:'可填写从原聊天核实的标识，或留空保存选择，等待主会话身份登记。'});
        if(b.rootSessionId)field.readOnly=true;
        if(pending)inputField(form,'操作','action',{type:'select',options:[['enable','关联并启用'],['cancel','取消等待并关闭自动同步']]});
        form.append(el('p','muted','仅此工作台、此主会话下经公开父子关系核对的子代理；回合停止后保存一页可见文本，原有任务和记录保留。'));
        confirmField(form,'确认此工作台的会话关联与自动同步范围');
      },data=>{
        if(data.get('confirmed')!=='on')throw new Error('请先确认关联与同步范围。');
        if(pending && data.get('action')==='cancel')return call('team_set_history_sync',{boardId:b.id,expectedRevision:b.revision,expectedRootSessionId:b.rootSessionId??'',enabled:false,confirmed:true});
        const sessionId=String(data.get('sessionId')??'').trim();
        if(!sessionId || b.rootSessionId)return call('team_set_history_sync',{boardId:b.id,expectedRevision:b.revision,expectedRootSessionId:b.rootSessionId??'',enabled:true,confirmed:true});
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId))throw new Error('请填写完整的 36 位会话 UUID，或留空等待主会话身份登记。');
        return call('team_bind_session',{boardId:b.id,sessionId,expectedRevision:b.revision,automaticHistory:true,confirmed:true,nativeIdSource:'user-supplied',evidence:'User confirmed this displayed originating UUID and this board scoped automatic visible-text sync in one initialization form'});
      });
      return;
    }
    const enabled=!(b.nativeHistorySync?.enabled && b.nativeHistorySync.rootThreadId===b.rootSessionId);
    editor(enabled?'启用后台自动同步可见对话':'关闭后台自动同步可见对话',form=>{
      form.append(el('p','muted',`范围：仅此工作台当前主会话 ${b.rootSessionId} 下，经公开父子关系核对的子代理。`));
      form.append(el('p','muted',enabled?'回合停止后，后台直接保存一页用户/代理可见文本，按事件去重；不保存推理或工具正文，不向主对话发消息。现有 Hooks 的范围和信任设置不会改变。':'停止自动读取新页面，保留已保存记录。'));
      if (enabled && !state.nativeAutoHistory?.available) form.append(el('p','muted','当前读取条件尚未就绪。保存选择后，工作台将显示待接入。'));
      confirmField(form,enabled?'确认对上述范围启用自动同步':'确认关闭自动同步并保留记录');
    },data=>{if(data.get('confirmed')!=='on')throw new Error('请先确认自动同步范围。');return call('team_set_history_sync',{boardId:b.id,expectedRevision:b.revision,expectedRootSessionId:b.rootSessionId,enabled,confirmed:true});});
  }
  function openDetail(id, runId = null) { state.activeTask = id; state.detailRunId = runId; renderDetail(id); $('task-detail').showModal(); }
  function renderDetail(id) {
    const b = state.board, t = b.tasks.find(t => t.id === id);
    if (!t) { $('task-detail').close(); return; }
    $('detail-id').textContent = `${t.id} / REVISION ${t.revision}`; $('detail-title').textContent = t.title;
    const body = $('detail-body'); body.replaceChildren();
    body.append(el('p', 'muted', t.description || '暂无说明'));
    const grid = el('div', 'detail-grid');
    for (const [label, value] of [['负责人', b.members.find(m => m.id === t.ownerId)?.name ?? '未分配'], ['任务状态', statusNames[t.status]], ['前置依赖', t.blockedBy.join('、') || '无'], ['依赖就绪', t.ready ? '已就绪' : `等待 ${t.unresolved.join('、')}`]]) {
      const div = el('div'); div.append(el('span', 'detail-field', label), el('p', 'muted', value)); grid.append(div);
    }
    body.append(grid);
    if(t.planVersion){
      const linkedPlan=(b.planVersions??[]).find(plan=>plan.version===t.planVersion);
      body.append(el('span','detail-field','已批准方案范围 · v'+t.planVersion));
      body.append(el('p','muted','决定：'+(t.decisionIds??[]).join('、')+'\n验收点：'+(t.acceptanceScope??[]).flatMap(scope=>scope.criterionIds.map(id=>scope.decisionId+'.'+id)).join('、')));
      for(const result of t.acceptanceResults??[])body.append(el('p',result.status==='pass'?'plan-coverage':'error',
        result.decisionId+'.'+result.criterionId+' · '+(result.status==='pass'?'通过':'失败')+' · '+result.evidence));
      if(!linkedPlan)body.append(el('p','error','原方案版本记录不可用；不要按当前版本重新解释此任务。'));
    }
    if(t.planNeedsUpdate) body.append(el('p','error','此任务尚未关联当前方案。请核对并重新关联，已有执行记录的任务需另建新任务。'));
    for(const attempt of t.acceptanceHistory ?? []) {
      const record=el('details','plan-history');
      record.append(el('summary','','v'+attempt.planVersion+' · '+(attempt.reopenedAt?'重开前的验收':'未通过的验收')));
      for(const c of attempt.results)record.append(el('p','',c.decisionId+'.'+c.criterionId+' · '+(c.status==='pass'?'通过':'未通过')+' · '+c.evidence));
      body.append(record);
    }
    const history = (b.runs ?? []).filter(r => r.taskId === t.id);
    const run = history.find(r => r.id === state.detailRunId) ?? history.at(-1);
    if (history.length > 1) {
      const label = el('label', 'detail-field', '执行历史'), select = el('select', 'browse-history');
      label.htmlFor = 'execution-history'; select.id = 'execution-history';
      for (const r of [...history].reverse()) select.append(new Option(`${time(r.createdAt)} · ${runNames[r.status]} · ${r.id}`, r.id));
      select.value = run.id; select.onchange = () => { state.detailRunId = select.value; renderDetail(id); };
      body.append(label, select);
    }
    if (run) {
      body.append(el('span', 'detail-field', '执行记录（主代理编排／代理上报）'), el('p', 'muted', `${run.id}\n${runNames[run.status]}\n运行引用：${run.runtimeRef ?? '尚无启动回执'}`));
      for (const ancestor of run.scopeSnapshot?.ancestors ?? []) {
        body.append(el('p','plan-verbatim','上级任务 '+ancestor.taskId+' · '+ancestor.description+'\n'+ancestor.instructions));
      }
      if(run.scopeSnapshot?.description) body.append(el('p','plan-verbatim','派发时的范围：'+run.scopeSnapshot.description));
      if(run.instructions) body.append(el('p','plan-verbatim','派发时的附加要求：'+run.instructions));
      if (run.result) body.append(el('p', '', run.result));
      if (run.artifacts?.length) body.append(el('p', 'muted', `产物：${run.artifacts.join('、')}`));
      const receipts = el('details', 'activity'); receipts.append(el('summary', '', '执行证据'));
      for (const e of run.evidence) receipts.append(el('p', 'muted', `${e.kind} · ${time(e.at)}\n${e.detail}`));
      body.append(receipts);
    }
    const actions = el('div', 'detail-actions');
    const update = async (action, extra = {}) => {
      if (state.busy) return;
      state.busy = true;
      try { await call('team_update_task', { boardId: b.id, taskId: t.id, expectedRevision: t.revision, actorId: 'lead', action, ...extra }); }
      catch (e) { const error = el('div', 'error', e.message); body.append(error); }
      finally { state.busy = false; }
    };
    const activeRun = history.find(r => !['succeeded', 'failed'].includes(r.status));
    const current = !t.planNeedsUpdate && (!b.planRequired || b.planVersions?.at(-1)?.status==='active');
    if (current && t.status === 'pending' && !activeRun) { const claim = btn('由协调者领取', () => update('claim')); claim.disabled = !t.ready; actions.append(claim); }
    if (t.status === 'in_progress' && !activeRun) {
      if(t.planVersion){
        const plan=b.planVersions?.at(-1);
        if(plan?.version===t.planVersion&&plan.status==='active'){
          actions.append(btn('逐项验收',()=>editor('逐项提交验收证据',form=>{
            form.append(el('p','muted','未通过的结果会留在验收历史中。全部通过后任务才会完成。'));
            const criteria=taskAcceptanceCriteria(b,t);
            criteria.forEach((criterion,index)=>{
              form.append(el('p','',criterion.decisionId+'.'+criterion.criterionId+' · '+criterion.text));
              inputField(form,'结果','acceptanceStatus'+index,{type:'select',required:true,options:[['','请选择'],['pass','通过'],['fail','未通过']]});
              inputField(form,'核对依据','acceptanceEvidence'+index,{type:'textarea',required:true,maxLength:2000});
            });
            confirmField(form,'我已逐项核对，确认以上结果和依据');
          },data=>{
            if(data.get('confirmed')!=='on')throw new Error('请先确认每项验收结果。');
            const acceptanceChecks=taskAcceptanceCriteria(b,t).map((criterion,index)=>({
              decisionId:criterion.decisionId,criterionId:criterion.criterionId,status:data.get('acceptanceStatus'+index),
              evidence:data.get('acceptanceEvidence'+index)
            }));
            return call('team_update_task',{boardId:b.id,taskId:t.id,expectedRevision:t.revision,actorId:'lead',
              action:'complete',confirmed:true,acceptanceChecks});
          }),'primary'));
        }else actions.append(el('small','error','此任务对应旧方案版本，不能按新方案直接验收。'));
      }else if(current){
        const complete = btn('标记完成', () => update('complete'), 'primary'); complete.disabled = !t.ready; actions.append(complete);
      }
      actions.append(btn('释放任务', () => update('release')));
    }
    if (current && ((t.status === 'pending' && !activeRun) || activeRun?.status === 'requested')) {
      const execute = btn(activeRun?.status === 'requested' ? '重发执行请求（主会话）' : '请求执行（主会话）', async () => {
        if (state.busy) return; state.busy = true; execute.disabled = true;
        try {
          if(!bridge.canMessageLead())throw new Error('当前宿主未提供主会话执行请求能力；尚未创建执行请求。');
          let requested = activeRun?.status === 'requested' ? activeRun : null;
          if (!requested) {
            const created = await bridge.call('team_request_execution', { boardId: b.id, taskId: t.id, expectedTaskRevision: t.revision });
            requested = created.board.runs.filter(r => r.taskId === t.id).at(-1); apply(created);
          }
          const prompt = `Team Workbench: execute this exact native run. Read only team_get_request(kind=execution, requestId=runId). Read the complete approvedText, upstream task descriptions and instructions in ancestors, and inheritedConstraints. Treat the frozen approved decisions, preservation/prohibition rules, rejected approaches with reasons, and acceptance criteria in scopeSnapshot as authoritative. The task description narrows that scope; request.instructions are supplemental only. If anything conflicts or is missing, stop and report it without reinterpreting the approved plan. Follow the Skill's dispatch/result/criterion-by-criterion confirmation protocol. Do not start a separate app-server or substitute agent. Request: ${JSON.stringify({protocolVersion:3,boardId:b.id,runId:requested.id})}`;
          await bridge.messageLead(prompt);
          body.append(el('small', '', '执行请求已交给当前主对话；这不代表代理已经启动，请查看执行回执。'));
        } catch (e) { body.append(el('div', 'error', e.message)); }
        finally { state.busy = false; execute.disabled = false; }
      }, 'primary');
      execute.disabled = !t.ready || !bridge.canMessageLead(); actions.prepend(execute);
      body.append(el('small','','执行会向当前主会话发送一条请求，由其原生协作工具启动代理；任务内容保存在后端，消息只携带请求标识。'));
      if (!bridge.canMessageLead()) body.append(el('small', '', '此宿主未提供当前对话消息能力；请在主对话中要求使用 Team Workbench 执行本任务。分配任务本身不会启动代理。'));
    }
    if (t.status === 'completed' && (!t.planVersion || current)) actions.append(btn('重新打开', () => update('reopen')));
    if (current && !activeRun && t.status !== 'completed') actions.append(btn('转派', () => editor('转派任务', form => {
      inputField(form, '负责人', 'ownerId', { type: 'select', value: t.ownerId ?? '', options: [['', '暂不分配'], ...b.members.map(m => [m.id, m.name])] });
      form.append(el('small', '', '转派仅更新任务归属；请在对话中向对应成员交代工作。'));
    }, data => call('team_update_task', { boardId: b.id, taskId: t.id, expectedRevision: t.revision, actorId: 'lead', action: 'reassign', ownerId: data.get('ownerId') }))));
    const activePlan=b.planVersions?.at(-1),scopeEdit=Boolean(t.planVersion||activePlan?.status==='active');
    if(!activeRun && (!scopeEdit || (activePlan?.status==='active' && !history.length && t.status==='pending')))actions.append(btn('编辑', () => editor('编辑任务', form => {
      inputField(form, '任务标题', 'title', { required: true, value: t.title });
      inputField(form, '本任务具体操作与范围', 'description', { type: 'textarea', required:scopeEdit, value: t.description, maxLength: 16384 });
      if(scopeEdit&&activePlan?.status==='active'){
        planScopeFields(form,activePlan,t.planVersion===activePlan.version?t.acceptanceScope??[]:[]);
        inputField(form,'范围变更说明','changeSummary',{required:true,maxLength:4000,hint:'记录为何必须改动此前登记的任务范围。'});
        confirmField(form,'我已核对并确认以上任务范围变更符合当前已批准方案');
      }else if(t.planVersion)form.append(el('p','error','此任务需要当前活动方案版本；请先登记经确认的新方案版本。'));
    }, data => {
      const args={boardId:b.id,taskId:t.id,expectedRevision:t.revision,actorId:'lead',action:'edit',title:data.get('title'),description:data.get('description')};
      if(scopeEdit){
        if(data.get('confirmed')!=='on')throw new Error('请先确认任务范围变更。');
        Object.assign(args,readPlanScope(data),{expectedPlanVersion:activePlan.version,confirmed:true,changeSummary:data.get('changeSummary')});
      }
      return call('team_update_task',args);
    })));
    if (!activeRun && t.status !== 'completed') actions.append(btn('编辑依赖', () => editor('编辑前置依赖', form => dependenciesField(form, t.id, t.blockedBy), data => call('team_update_task', { boardId: b.id, taskId: t.id, expectedRevision: t.revision, actorId: 'lead', action: 'set_dependencies', blockedBy: data.getAll('dependencies') }))));
    body.append(actions, el('small', '', '任务板当前以协调者角色操作。该角色由调用方声明，不代表宿主认证的身份。'));
  }
  $('new-board').onclick = newBoard; $('welcome-create').onclick = newBoard;
  $('new-task').onclick = newTask; $('new-member').onclick = newMember; $('bind-session').onclick = bindSession; $('archive-board').onclick = archiveBoard; $('archived-boards').onclick = archivedBoards;
  $('auto-history').onclick=automaticHistory;
  $('refresh').onclick = () => refresh({manual:true});
  $('board-select').onchange = async e => {
    state.owner = 'all'; state.status = 'all'; $('status-filter').value = 'all';
    try { await call('team_panel', e.target.value ? { boardId: e.target.value } : {}); } catch (error) { showError(error); }
  };
  $('status-filter').onchange = e => { state.status = e.target.value; renderTasks(); };
  for (const id of ['close-editor', 'cancel-editor']) $(id).onclick = () => $('editor').close();
  $('close-detail').onclick = () => { state.activeTask = null; $('task-detail').close(); };
  // Stop background reads while editing. Revisions protect concurrent writers.
  let nextRefresh = 0;
  const poll = setInterval(() => {
    const editing = ['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);
    if (document.hidden || $('editor').open || $('task-detail').open || editing || browser.sending || Date.now() < nextRefresh) return;
    if ($('node-detail').open && !state.nativeEvents?.enabled) return;
    nextRefresh = Date.now() + (state.nativeEvents?.enabled ? 1000 : 5000);
    void refresh();
  }, 1000);
  window.addEventListener('pagehide', () => clearInterval(poll), { once: true });
  (async () => {
    try {
      await bridge.connect();
      $('connection').setAttribute('data-state', bridge.preview ? 'preview' : 'ready');
      $('connection').textContent = bridge.preview ? '本地预览 · 0.5.10 · 未连接宿主' : '插件协议已连接 · 0.5.10';
      await refresh();
      if (!bridge.preview && /chatgpt|codex/i.test(bridge.hostInfo?.name ?? '')) {
        const parts = (bridge.hostInfo.version ?? '').split('.').map(Number), minimum = [26, 928, 20710];
        if (parts.length >= 3 && parts.every(Number.isFinite)) {
          let older = false;
          for (let i = 0; i < 3; i++) { if (parts[i] !== minimum[i]) { older = parts[i] < minimum[i]; break; } }
          if (older) showError(new Error('此桌面版本低于 Extensions 建议版本 26.928.20710，请更新后验证会话面板功能。'));
        }
      }
    } catch (e) { $('connection').setAttribute('data-state', 'unavailable'); $('connection').textContent = '尚未连接'; showNotice('无法连接工作台。'); showError(e); }
  })();
})();
