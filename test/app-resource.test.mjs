import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import vm from 'node:vm';

const root = resolve(import.meta.dirname, '..');
function fixture(t, { missingUi = false, automaticHistory = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'workbench-resource-regression-'));
  for (const name of ['src', 'ui']) cpSync(join(root, name), join(dir, name), { recursive: true });
  if (missingUi) rmSync(join(dir, 'ui'), { recursive: true });
  const child = spawn(process.execPath, [join(dir, 'src/server.mjs')], {
    cwd: dir, env: { ...process.env, CODEX_HOME: join(dir, 'isolated-codex-home'), TEAM_WORKBENCH_DATA: join(dir, 'isolated-data'),
      TEAM_WORKBENCH_NATIVE_EVENTS:'', PLUGIN_DATA:automaticHistory ? join(dir,'isolated-plugin-data') : '' },
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const pending = new Map(); let next = 0, stderr = '';
  child.stderr.on('data', d => { stderr += d; });
  createInterface({ input: child.stdout }).on('line', line => {
    const response = JSON.parse(line), waiter = pending.get(response.id);
    if (waiter) { clearTimeout(waiter.timer); pending.delete(response.id); waiter.resolve(response); }
  });
  const ended = new Promise(resolve => child.on('exit', resolve));
  t.after(async () => {
    child.stdin.end(); await ended;
    for (const waiter of pending.values()) clearTimeout(waiter.timer);
    assert(resolve(dir).startsWith(resolve(tmpdir()) + sep));
    rmSync(dir, { recursive: true, force: true });
    assert.equal(stderr, '');
  });
  return { dir, request(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++next, timer = setTimeout(() => { pending.delete(id); reject(new Error('MCP resource response timeout')); }, 3000);
      pending.set(id, { resolve, timer });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }};
}
async function initialize(c) {
  return c.request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'isolated-resource-regression', version: '1' } });
}
const resource = c => c.request('resources/read', { uri: 'ui://team-workbench/panel' });

test('inline history cards preserve fullscreen support and the manual thread entrypoint', async t => {
  const c = fixture(t); await initialize(c);
  const tool = (await c.request('tools/list')).result.tools.find(tool => tool.name === 'team_panel');
  assert.deepEqual(tool._meta['openai/ui'].entrypoints, [{ type: 'thread' }]);
  const uris = [tool._meta.ui.resourceUri, 'ui://team-workbench/panel',
    'ui://team-workbench/panel/0.5.1', 'ui://team-workbench/panel/0.5.2', 'ui://team-workbench/panel/0.5.3', 'ui://team-workbench/panel/0.5.4', 'ui://team-workbench/panel/0.5.5', 'ui://team-workbench/panel/0.5.6'];
  for (const uri of uris) {
    const response = await c.request('resources/read', { uri });
    assert.equal(response.error, undefined);
    const content = response.result.contents[0];
    assert.equal(content.uri, uri);
    assert.equal(content.mimeType, 'text/html;profile=mcp-app');
    assert.equal(content._meta['openai/ui'].preferredDisplayMode, 'inline',
      'remounted tool-result cards must not request fullscreen as their initial mode');
    assert(content._meta['openai/ui'].availableDisplayModes.includes('fullscreen'),
      'explicit thread entrypoint must retain fullscreen support');
    assert(content._meta['openai/ui'].availableDisplayModes.includes('inline'));
    assert.deepEqual(content._meta.ui.csp, { connectDomains: [], resourceDomains: [] });
  }
  // The host invokes a thread entrypoint with {} and chooses fullscreen itself.
  const opened = await c.request('tools/call', { name: 'team_panel', arguments: {} });
  assert.equal(opened.result.isError, undefined);
  assert.deepEqual(opened.result.structuredContent.boards, [],
    'resource reads and opening an empty entrypoint must not create workbench data');
});

test('a running MCP connection retains its complete UI after an upgrade prunes its old UI directory', async t => {
  const c = fixture(t); await initialize(c);
  const before = (await resource(c)).result.contents[0];
  assert(before.text.includes('请求主会话关联并同步'));
  assert(!before.text.includes('/* APP_JS */'));
  for(const version of ['0.4.2','0.5.1','0.5.2','0.5.3','0.5.4','0.5.5','0.5.6']){
    const oldUri=`ui://team-workbench/panel/${version}`;
    const alias=await c.request('resources/read',{uri:oldUri});
    assert.equal(alias.result.contents[0].uri,oldUri);assert.equal(alias.result.contents[0].text,before.text);
  }
  assert.equal((await c.request('resources/read',{uri:'ui://unrelated/panel/0.5.1'})).error.code,-32002);
  rmSync(join(c.dir, 'ui'), { recursive: true }); // Only this isolated fixture.
  const after = await resource(c);
  assert.equal(after.result.contents[0].text, before.text);
  assert.equal(after.result.contents[0].mimeType, 'text/html;profile=mcp-app');
});

test('missing UI files return an error with the original request ID while task tools remain usable', async t => {
  const c = fixture(t, { missingUi: true }); await initialize(c);
  const response = await resource(c);
  assert.equal(typeof response.id, 'number');
  assert.equal(response.error.code, -32001);
  assert(response.error.message.includes('Reload the plugin connection'));
  const data = await c.request('tools/call', { name: 'team_snapshot', arguments: {} });
  assert.equal(data.result.isError, undefined);
  assert(Array.isArray(data.result.structuredContent.boards));
});

class Element {
  constructor(tag = 'div', text = '') { this.tagName = tag; this.children = []; this.attributes = {}; this.open = false; this.hidden = false; this._text = text; this.style = {}; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  append(...nodes) { this.children.push(...nodes); }
  prepend(...nodes) { this.children.unshift(...nodes); }
  replaceChildren(...nodes) { this._text = ''; this.children = [...nodes]; }
  setAttribute(k, v) { this.attributes[k] = v; }
  addEventListener() {}
  close() { this.open = false; }
  showModal() { this.open = true; }
}

function mountPanel(html, respond) {
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  assert.equal(scripts.length, 1);
  const ids = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(m => [m[1], new Element()]));
  ids['editor-form'].append(ids['editor-fields']);
  const document = { hidden: false, documentElement: { dataset: { preview: 'false' }, style: { setProperty() {} } },
    getElementById: id => ids[id], createElement: tag => new Element(tag) };
  let listener;
  const window = { addEventListener(type, fn) { if (type === 'message') listener = fn; } };
  const deliver = data => listener({source:window.parent, data:{jsonrpc:'2.0', ...data}});
  window.parent = {postMessage(message) { if (message.id) respond(message, result => deliver({id:message.id, result})); }};
  const context = { document, window, Option: class extends Element { constructor(text, value) { super('option', text); this.value = value; } },
    setTimeout, clearTimeout, setInterval: () => 1, clearInterval() {}, console, FormData: class {
      constructor(form) {const all=n=>[n,...n.children.flatMap(all)];this.values=new Map();for(const n of all(form).filter(n=>n.name&&(n.type!=='checkbox'||n.checked))){if(!this.values.has(n.name))this.values.set(n.name,[]);this.values.get(n.name).push(n.type==='checkbox'?(n.value??'on'):n.value);}}
      get(name) {return this.values.get(name)?.[0] ?? null;}
      getAll(name) {return this.values.get(name) ?? [];}
    } };
  vm.runInNewContext(scripts[0], context, { filename: 'actual-mcp-resource.js', timeout: 1000 });
  return {ids, notify: (method, params) => deliver({method, params})};
}

test('the panel notice follows current board member activity and history reads', async t => {
  const c = fixture(t); await initialize(c);
  const createBoard = async (title, sessionId) => {
    const response = await c.request('tools/call', {name:'team_create_board', arguments:{title, sessionId}});
    const board = response.result.structuredContent.board;
    board.nativeHistorySync = {enabled:true, rootThreadId:board.rootSessionId};
    return board;
  };
  const first = await createBoard('Active board', '00000000-0000-4000-8000-000000009010');
  const second = await createBoard('Quiet board', '00000000-0000-4000-8000-000000009011');
  const boards = [first, second].map(({id, title}) => ({id, title}));
  const html = (await resource(c)).result.contents[0].text;
  let selected = first, journalState = 'waiting-for-callback';
  const {ids} = mountPanel(html, (message, reply) => {
    if (message.method === 'ui/initialize') return reply({hostCapabilities:{serverTools:{}}});
    if (message.params.name === 'team_panel') selected = [first, second].find(b => b.id === message.params.arguments.boardId) ?? null;
    reply({structuredContent:structuredClone({boards, board:selected, nativeAutoHistory:{available:true, enabled:!!selected},
      nativeEvents:{enabled:true, state:journalState, applied:0}})});
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ids['auto-history'].textContent, '自动同步对话：开');
  const notice = ids.notice;
  assert.equal(notice.hidden, true, 'a bound board awaiting its first callback is quiet');
  journalState = 'connected-to-local-hook-journal';
  await ids.refresh.onclick();
  assert.equal(notice.hidden, true, 'a shared journal alone is not this board’s member activity');

  const now = Date.now();
  const ago = seconds => new Date(now - seconds * 1000).toISOString();
  const member = {id:'notice-member', name:'回归测试成员', role:'member', parentId:'lead', relation:'session_association',
    source:'hook', nativeId:'00000000-0000-4000-8000-000000009012'};
  first.members.push(member);
  const historyScope = {nativeId:member.nativeId, rootThreadId:first.rootSessionId, bindingGeneration:first.bindingGeneration ?? 0};
  const refreshMember = async () => { first.revision++; await ids.refresh.onclick(); };
  const expectMemberNotice = pattern => {
    assert.equal(notice.hidden, false);
    assert(notice.textContent.includes(member.name), notice.textContent);
    assert.match(notice.textContent, pattern);
  };
  member.nativeHistoryRead = {...historyScope, status:'succeeded', readAt:ago(180)};
  await refreshMember();
  assert.equal(notice.hidden, true, 'an old completed read is quiet');

  for (const [event, state, status, seconds, pattern] of [
    ['SubagentStart', 'running', 'start_observed', 4, /开始|启动/],
    ['SubagentStop', 'idle', 'stop_observed', 3, /结束|停止/]
  ]) {
    const observedAt = ago(seconds);
    member.status = status;
    member.nativeLifecycle = {event, observedAt, turnId:'notice-turn'};
    member.runtimeObservation = {source:'native-command-hook', sourceThreadId:first.rootSessionId, state, evidence:event, observedAt, turnId:'notice-turn'};
    first.events.push({at:observedAt, kind:'native_lifecycle', detail:`${member.id}: ${event}`});
    await refreshMember();
    expectMemberNotice(pattern);
  }
  member.nativeHistoryRead = {...historyScope, status:'succeeded', readAt:ago(2)};
  await refreshMember();
  expectMemberNotice(/已同步|同步成功|同步完成/);
  const reason = '无法读取此成员的回合记录';
  member.nativeHistoryRead = {...member.nativeHistoryRead, status:'failed', attemptedAt:ago(1), reason};
  await refreshMember();
  expectMemberNotice(/失败/);
  assert(notice.textContent.includes(reason), notice.textContent);

  const select = value => ids['board-select'].onchange({target:{value}});
  await select(second.id);
  assert.equal(ids['board-title'].textContent, second.title);
  assert.equal(notice.hidden, true, 'switching to a quiet board clears the previous failure');
  await select(first.id);
  expectMemberNotice(/失败/);
  await select('');
  assert.equal(ids.workspace.hidden, true);
  assert.equal(notice.hidden, true, 'leaving the board clears its member notice');
});

test('a reopened card restores its explicit board and late replies cannot undo a local selection', async t => {
  const c = fixture(t); await initialize(c);
  const tool = async (name, args) => (await c.request('tools/call', {name, arguments:args})).result;
  const first = (await tool('team_create_board', {title:'Original card board', sessionId:'00000000-0000-4000-8000-000000009002'})).structuredContent.board;
  const second = (await tool('team_create_board', {title:'Explicit selection'})).structuredContent.board;
  const empty = await tool('team_snapshot', {});
  assert.equal(empty.structuredContent.board, null);
  const opened = await tool('team_panel', {boardId:first.id});
  await tool('team_set_history_sync', {boardId:first.id, expectedRevision:first.revision, expectedRootSessionId:first.rootSessionId,
    enabled:true, confirmed:true});
  const exact = await tool('team_snapshot', {boardId:first.id});
  assert.equal(exact.structuredContent.nativeAutoHistory.available, false);
  assert.equal(exact.structuredContent.board.syncInitialization.state, 'waiting-for-reader');
  const chosen = await tool('team_panel', {boardId:second.id});
  const html = (await resource(c)).result.contents[0].text;
  const delivered = () => new Promise(resolve => setImmediate(resolve));
  for (const notice of ['tool-input', 'tool-result']) {
    const pending = [];
    const {ids, notify} = mountPanel(html, (message, reply) => {
      if (message.method === 'ui/initialize') return reply({hostCapabilities:{serverTools:{}}});
      pending.push({name:message.params.name, boardId:message.params.arguments.boardId, reply});
    });
    await delivered();
    assert.equal(pending[0].boardId, undefined);
    notify(`ui/notifications/${notice}`, notice === 'tool-input' ? {arguments:{boardId:first.id}} : opened);
    assert.equal(pending[1].name, 'team_snapshot');
    assert.equal(pending[1].boardId, first.id);
    pending[1].reply(exact); await delivered();
    pending[0].reply(empty); await delivered();
    assert.equal(ids['board-select'].value, first.id);
    notify('ui/notifications/tool-result', opened);
    assert.equal(ids['auto-history'].textContent,'自动同步对话：待接入');
    const oldRefresh = ids['refresh'].onclick();
    const selection = ids['board-select'].onchange({target:{value:second.id}});
    assert.equal(pending[2].boardId, first.id);
    assert.equal(pending[3].boardId, second.id);
    pending[3].reply(chosen); await selection;
    pending[2].reply(exact); await oldRefresh;
    notify('ui/notifications/tool-result', opened);
    notify('ui/notifications/tool-input', {arguments:{boardId:first.id}});
    assert.equal(ids['board-select'].value, second.id);
    assert.equal(pending.length, 4);
  }
});

test('the actual resources/read HTML boots through ui/initialize and tools/call with all bundled scripts', async t => {
  const c = fixture(t,{automaticHistory:true}); await initialize(c);
  const discovery = (await c.request('tools/list')).result.tools.find(tool => tool.name === 'team_panel');
  const uri = discovery._meta.ui.resourceUri;
  assert.equal(uri, 'ui://team-workbench/panel/0.5.10');
  const legacy = await resource(c);
  assert.equal(legacy.result.contents[0].uri, 'ui://team-workbench/panel');
  const session = {'openai/session':'fixture-anonymous-panel-session'};
  const board = (await c.request('tools/call', { name: 'team_create_board', arguments: { planRequired:false, title: 'Full resource fixture' }, _meta:session })).result.structuredContent.board;
  await c.request('tools/call', { name: 'team_create_task', arguments: { boardId: board.id, title: 'Resource fixture task' } });
  const html = (await c.request('resources/read', { uri })).result.contents[0].text;
  let settle, reject, holdSnapshot=false, releaseSnapshot, failSnapshot=false;
  const completed = new Promise((yes, no) => { settle = yes; reject = no; });
  const methods = [];
  const {ids} = mountPanel(html, (message, reply) => {
    methods.push(message.method);
    (async () => {
      const isSnapshot=message.method==='tools/call' && message.params.name==='team_snapshot';
      if(isSnapshot && holdSnapshot)await new Promise(resolve=>{releaseSnapshot=resolve;});
      const result = isSnapshot && failSnapshot ? {isError:true,structuredContent:{error:{code:'TEST_FAILURE',message:'Fixture refresh failed'}}}
        : message.method === 'ui/initialize'
        ? { hostCapabilities: { serverTools: {}, message:{text:{}}, experimental:{'openai/message':{}} }, hostContext: {}, hostInfo: { name: 'Deterministic fixture' } }
        : message.method==='ui/message' ? {}
        : (await c.request(message.method, {...message.params, _meta:session})).result;
      reply(result);
      if (message.method === 'tools/call') setImmediate(settle);
    })().catch(reject);
  });
  await completed;
  assert.deepEqual(methods, ['ui/initialize', 'tools/call']);
  assert.equal(ids['board-title'].textContent, 'Full resource fixture');
  assert.equal(ids['stat-total'].textContent, '1');
  assert.equal(ids['completion-label'].textContent,'0 / 1 · 0%');
  assert.equal(ids['completion-meter'].value,0);assert.equal(ids['completion-meter'].max,1);
  assert(!ids['activity-list'].children.some(n=>n.className?.includes('activity-new')),'initial activity must not replay as new');
  assert(ids['task-list'].textContent.includes('Resource fixture task'));
  assert.equal(ids['error'].hidden, true, ids['error'].textContent);
  const walk=n=>[n,...n.children.flatMap(walk)];
  await ids['refresh'].onclick();
  assert(ids['refresh-status'].textContent.includes('数据未变化'));
  await c.request('tools/call',{name:'team_create_task',arguments:{boardId:board.id,title:'External refresh change'}});
  await ids['refresh'].onclick();
  assert(ids['refresh-status'].textContent.includes('数据已更新'));assert.equal(ids['stat-total'].textContent,'2');
  assert.equal(ids['activity-list'].children.filter(n=>n.className?.includes('activity-new')).length,1);
  await ids['refresh'].onclick();assert(!ids['activity-list'].children.some(n=>n.className?.includes('activity-new')),'unchanged refresh must not replay animation');
  holdSnapshot=true;const count=methods.length,pendingRefresh=ids['refresh'].onclick();
  assert.equal(ids['refresh'].disabled,true);assert(ids['refresh-status'].textContent.includes('正在刷新'));
  await ids['refresh'].onclick();assert.equal(methods.length,count+1);
  holdSnapshot=false;releaseSnapshot();await pendingRefresh;assert.equal(ids['refresh'].disabled,false);
  const leadCard=walk(ids['team-map']).find(n=>n.attributes['aria-label']==='查看成员：协调者');await leadCard.onclick();
  await c.request('tools/call',{name:'team_append_record',arguments:{boardId:board.id,nodeKind:'member',nodeId:'lead',recordId:'refresh-new-record',role:'note',text:'New saved node record',evidence:'Isolated stdio refresh regression'}});
  await ids['refresh'].onclick();assert(ids['node-body'].textContent.includes('New saved node record'));assert(ids['refresh-status'].textContent.includes('数据已更新'));
  ids['close-node'].onclick();failSnapshot=true;await ids['refresh'].onclick();
  assert(ids['refresh-status'].textContent.includes('刷新失败'));assert(ids['error'].textContent.includes('Fixture refresh failed'));assert.equal(ids['refresh'].disabled,false);
  failSnapshot=false;

  // Exercise the actual bundled UI handlers against a real isolated stdio MCP.
  // The host frame is a protocol fixture, never a real Desktop acceptance claim.
  const submit=()=>ids['editor-form'].onsubmit({preventDefault(){}});
  const fieldByName=name=>walk(ids['editor-fields']).find(n=>n.name===name);
  const clickDetail=label=>walk(ids['detail-body']).find(n=>n.tagName==='button'&&n.textContent===label).onclick();
  const openTask=title=>walk(ids['task-list']).find(n=>n.className?.includes('task-row')&&n.textContent.includes(title)).onclick();
  ids['new-task'].onclick();fieldByName('title').value='Direct CRUD fixture';fieldByName('description').value='PRIVATE_TASK_INSTRUCTIONS_FIXTURE';await submit();
  let saved=(await c.request('tools/call',{name:'team_snapshot',arguments:{boardId:board.id}})).result.structuredContent.board;
  assert(saved.tasks.some(t=>t.title==='Direct CRUD fixture'));
  openTask('Direct CRUD fixture');await clickDetail('由协调者领取');await clickDetail('释放任务');await clickDetail('由协调者领取');await clickDetail('标记完成');assert.equal(ids['completion-label'].textContent,'1 / 3 · 33%');assert.equal(ids['completion-meter'].value,1);await clickDetail('重新打开');
  await clickDetail('编辑');fieldByName('title').value='Edited direct CRUD fixture';await submit();
  openTask('Edited direct CRUD fixture');await clickDetail('转派');fieldByName('ownerId').value='lead';await submit();
  openTask('Edited direct CRUD fixture');await clickDetail('释放任务');await clickDetail('编辑依赖');await submit();
  saved=(await c.request('tools/call',{name:'team_snapshot',arguments:{boardId:board.id}})).result.structuredContent.board;
  const target=saved.tasks.find(t=>t.title==='Edited direct CRUD fixture');assert.equal(target.status,'pending');assert.deepEqual(target.blockedBy,[]);
  const beforeCancel=methods.length;ids['new-task'].onclick();ids['cancel-editor'].onclick();assert.equal(methods.length,beforeCancel);
  assert.equal(methods.filter(m=>m==='ui/message').length,0,'CRUD, saved refresh, opening details and cancel do not message the lead');
  openTask('Edited direct CRUD fixture');
  const execution=walk(ids['detail-body']).find(n=>n.tagName==='button'&&n.textContent==='请求执行（主会话）');
  assert(execution);assert.equal(execution.disabled,false);assert(ids['detail-body'].textContent.includes('消息只携带请求标识'));
  const pending=execution.onclick();await execution.onclick();await pending;
  assert.equal(methods.filter(m=>m==='ui/message').length,1,'Only the explicit execution button sends one compact request');
  saved=(await c.request('tools/call',{name:'team_snapshot',arguments:{boardId:board.id}})).result.structuredContent.board;
  assert.equal(saved.runs.filter(r=>r.taskId===target.id).length,1);
  assert.equal(saved.runs.find(r=>r.taskId===target.id).scopeSnapshot.description,'PRIVATE_TASK_INSTRUCTIONS_FIXTURE');
  ids['close-detail'].onclick();

  ids['bind-session'].onclick();
  const field=walk(ids['editor-fields']).find(n=>n.name==='sessionId');
  assert.notEqual(field.readOnly,true);field.value='00000000-0000-4000-8000-000000009001';
  await ids['editor-form'].onsubmit({preventDefault(){}});
  assert.equal(ids['editor'].open,true);assert(ids['editor-fields'].textContent.includes('新绑定'));
  assert.equal((await c.request('tools/call',{name:'team_snapshot',arguments:{boardId:board.id}})).result.structuredContent.board.rootSessionId,null);
  walk(ids['editor-fields']).find(n=>n.name==='confirmed').checked=true;
  await ids['editor-form'].onsubmit({preventDefault(){}});
  assert.equal((await c.request('tools/call',{name:'team_snapshot',arguments:{boardId:board.id}})).result.structuredContent.board.rootSessionId,field.value);
  const readerAvailable = (await c.request('tools/call',{name:'team_snapshot',arguments:{boardId:board.id}})).result.structuredContent.nativeAutoHistory.available;
  assert.equal(ids['auto-history'].disabled,false);ids['auto-history'].onclick();
  await submit();assert.equal(ids['editor'].open,true);assert(ids['form-error'].textContent.includes('确认'));
  assert.equal((await c.request('tools/call',{name:'team_snapshot',arguments:{boardId:board.id}})).result.structuredContent.board.nativeHistorySync,undefined);
  fieldByName('confirmed').checked=true;await submit();
  assert.equal(ids['auto-history'].textContent, readerAvailable?'自动同步对话：开':'自动同步对话：待接入');
  ids['auto-history'].onclick();if (!readerAvailable) fieldByName('action').value='cancel';
  fieldByName('confirmed').checked=true;await submit();assert(ids['auto-history'].textContent.includes('关'));
  assert.equal(methods.filter(m=>m==='ui/message').length,1,'Automatic-sync configuration uses MCP and requires no main-chat request');
  ids['archive-board'].onclick();
  assert(ids['editor-fields'].textContent.includes('不会删除项目文件'));
  walk(ids['editor-fields']).find(n=>n.name==='confirmed').checked=true;
  await ids['editor-form'].onsubmit({preventDefault(){}});
  assert.equal(ids['workspace'].hidden,true);assert(ids['archived-boards'].textContent.includes('1'));
  ids['archived-boards'].onclick();walk(ids['editor-fields']).find(n=>n.name==='confirmed').checked=true;await submit();
  assert.equal(ids['workspace'].hidden,false);assert.equal(methods.filter(m=>m==='ui/message').length,1);
  ids['new-board'].onclick();fieldByName('title').value='Another direct board fixture';await submit();
  assert.equal(ids['board-title'].textContent,'Another direct board fixture');assert.equal(methods.filter(m=>m==='ui/message').length,1);
  assert.equal(ids['auto-history'].textContent,'自动同步对话：待关联');
  assert.equal(ids['auto-history'].disabled,false,'Pending initialization must have a usable setup/cancel entrypoint');
  ids['auto-history'].onclick();
  assert.equal(ids['editor'].open,true);assert(fieldByName('sessionId'));
  fieldByName('action').value='cancel';fieldByName('confirmed').checked=true;await submit();
  assert.equal(ids['auto-history'].textContent,'自动同步对话：关');
  const created=(await c.request('tools/call',{name:'team_snapshot',arguments:{boardId:ids['board-select'].value}})).result.structuredContent.board;
  assert.equal(created.rootSessionId,null);assert.equal(created.syncInitialization.requested,false);
  assert.equal(created.planRequired,true,'new UI workbenches require an approved plan by default');
  ids['auto-history'].onclick();fieldByName('confirmed').checked=true;await submit();
  assert.equal(ids['auto-history'].textContent,'自动同步对话：待关联');
  await ids['refresh'].onclick();assert.equal(ids['auto-history'].textContent,'自动同步对话：待关联');
  assert.equal(ids.connection.textContent,'插件协议已连接 · 0.5.10');
  const clickButton=(container,label)=>walk(ids[container]).find(n=>n.tagName==='button'&&n.textContent===label).onclick();
  clickButton('plan-content','登记已收敛方案');
  fieldByName('source').value='Current conversation fixture';
  fieldByName('approvedText').value='Preserve the approved paragraphs exactly.';
  fieldByName('approvalEvidence').value='User approved the exact fixture decisions.';
  fieldByName('d1instruction').value=fieldByName('approvedText').value;
  clickButton('editor-fields','＋ 保留项');
  fieldByName('d1preserve0text').value='Paragraph 1 stays verbatim.';
  clickButton('editor-fields','＋ 否决记录');
  fieldByName('d1rejected0approach').value='Rewrite the whole section.';
  fieldByName('d1rejected0reason').value='The approved change applies only to paragraph 1.';
  fieldByName('d1acceptance0text').value='The diff confirms paragraph 1 is unchanged.';
  fieldByName('confirmed').checked=true;
  await submit();
  assert.equal(ids.editor.open,false,ids['form-error'].textContent);
  await ids.refresh.onclick();
  assert(ids['plan-content'].textContent.includes('Paragraph 1 stays verbatim.'));
  assert(ids['plan-content'].textContent.includes('The approved change applies only to paragraph 1.'));
  ids['new-task'].onclick();fieldByName('title').value='Preserve paragraph one';fieldByName('description').value='Review the exact diff and report only the linked check.';
  const criterion=walk(ids['editor-fields']).find(node=>node.name==='acceptanceRefs');
  assert(criterion);criterion.checked=true;await submit();
  assert.equal(ids.editor.open,false,ids['form-error'].textContent);
  const planned=(await c.request('tools/call',{name:'team_snapshot',arguments:{boardId:created.id}})).result.structuredContent.board;
  assert.deepEqual(planned.tasks[0].decisionIds,['D1']);
  assert.deepEqual(planned.tasks[0].acceptanceScope,[{decisionId:'D1',criterionIds:['C1']}]);
  assert(ids['plan-content'].textContent.includes('task-1'));
  openTask('Preserve paragraph one');
  await clickDetail('由协调者领取');
  await clickDetail('逐项验收');
  fieldByName('acceptanceStatus0').value='fail';
  fieldByName('acceptanceEvidence0').value='Paragraph one changed unexpectedly.';
  fieldByName('confirmed').checked=true;
  await submit();
  assert(ids['form-error'].textContent.includes('已保存'));
  fieldByName('acceptanceStatus0').value='pass';
  fieldByName('acceptanceEvidence0').value='Reverted paragraph one and verified the diff.';
  await submit();
  assert.equal(ids.editor.open,false,ids['form-error'].textContent);
  openTask('Preserve paragraph one');
  assert(ids['detail-body'].textContent.includes('Paragraph one changed unexpectedly.'));
  ids['close-detail'].onclick();
  clickButton('plan-content','验收整个方案');
  fieldByName('evidence').value='Verified complete diff.';
  fieldByName('confirmed').checked=true;
  await submit();
  assert(ids['plan-status'].textContent.includes('已验收'),ids['form-error'].textContent);
  clickButton('plan-content','修订方案');
  assert.equal(fieldByName('d1rejected0reason').value,'The approved change applies only to paragraph 1.');
  fieldByName('approvalEvidence').value='Second approval';
  fieldByName('changeSummary').value='Clarified preservation requirement';
  fieldByName('confirmed').checked=true;
  await submit();
  assert(ids['plan-status'].textContent.includes('v2'),ids['form-error'].textContent);
  assert.equal(methods.filter(m=>m==='ui/message').length,1,'Creation and initialization never send an implicit main-chat message');
});
