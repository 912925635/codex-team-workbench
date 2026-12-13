import { validate, BoardError } from './validation.mjs';
import { requestExecution, recordExecution } from './execution.mjs';
import { recordWorkflow, appendRecord, readRecords, importThreadPage } from './browse.mjs';
import { bindAgentActivity } from './history-sync.mjs';
import { syncNativeEvents } from './native-events.mjs';
import { syncNativeTopology } from './native-topology.mjs';
import { syncNativeHistory } from './native-history.mjs';
import { getRequest } from './requests.mjs';
import { configureAutoHistory, ensureAutoHistoryWatch, scheduleAutoHistory, autoHistoryStatus } from './auto-history.mjs';
import { requestHostAction, recordHostAction } from './host-actions.mjs';
const str = (maxLength = 200) => ({ type: 'string', minLength: 1, maxLength });
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const ids = { type: 'array', items: str(), maxItems: 100 };
const revision = { type: 'integer', minimum: 1 };
const natural = { type: 'integer', minimum: 0 };
const identityFields = { runtimeRef: str(300), nativeId: str(), hostId:str(), spawnCallId:str(), nativeIdSource: { type: 'string', enum: ['host-env', 'host-spawn-receipt', 'public-thread-read', 'user-supplied'] }, evidence: str(4000) };
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
// Version the view independently of any host-cached old tool/resource metadata.
export const UI_URI = 'ui://team-workbench/panel/0.5.10';
export const LEGACY_UI_URI = 'ui://team-workbench/panel';
export const tools = [
  { name: 'team_panel', title: '团队工作台', description: 'Open the persistent shared task board and team map. With boardId, remember that selection if the host supplies anonymous session metadata; {} reopens it. This correlation is not a native Codex thread ID. Does not discover or control agents.',
    inputSchema: obj({ boardId: str() }), annotations: write,
    _meta: { ui: { resourceUri: UI_URI }, 'openai/ui': { entrypoints: [{ type: 'thread' }] } } },
  {name:'team_request_host_action',description:'Record a user-requested exact-target navigation or supported continuation. Does not execute the host operation. A message acknowledgment is not success.',inputSchema:obj({boardId:str(),memberId:str(),kind:{type:'string',enum:['navigate','resume']},instructions:str(16384),expectedNativeId:str()},['boardId','memberId','kind']),annotations:write},
  {name:'team_get_request',description:'Read one exact execution/host-action request with its frozen scope and required target/parent revisions. Approved decisions, preservation/prohibition rules, rejected approaches with reasons, and acceptance criteria are authoritative; task description narrows the operation, and request.instructions only add directions within that scope. For continuation, use the exact scopeSnapshot from the original run. Returns no unrelated tasks, messages or work history.',inputSchema:obj({boardId:str(),requestId:str(),kind:{type:'string',enum:['execution','host-action']}},['boardId','requestId','kind']),annotations:readOnly},
  {name:'team_set_history_sync',description:'After explicit user confirmation, enable/disable automatic bounded visible-text sync for this exact board root. For an unbound board, an empty expectedRootSessionId requests or cancels pending initialization. A confirmed choice waits for the exact lead identity and reader availability. Existing history is retained; no native agent or Hook configuration is changed.',inputSchema:obj({boardId:str(),expectedRevision:revision,expectedRootSessionId:{type:'string',maxLength:200},enabled:{type:'boolean'},confirmed:{type:'boolean'}},['boardId','expectedRevision','expectedRootSessionId','enabled','confirmed']),annotations:write},
  {name:'team_record_host_action',description:'Record one exact supported host result with its actual source. ui/open-link acknowledgment is accepted, not visual success; ui/message delivery alone cannot succeed. User-confirmed cancelled only closes the local workbench wait and never sends a message or stops a native operation.',inputSchema:obj({boardId:str(),actionId:str(),expectedRevision:revision,nativeId:str(),status:{type:'string',enum:['sent','accepted','succeeded','failed','cancelled']},source:{type:'string',enum:['codex-app-tools.navigate_to_codex_page','collaboration.followup_task','collaboration.send_message','ui/message','ui/open-link','panel-user-confirmation']},confirmed:{type:'boolean'},result:str(2000)},['boardId','actionId','expectedRevision','nativeId','status','source','result']),annotations:write},
  { name: 'team_snapshot', description: 'List boards or read one board, including task revisions and source-labeled observations. Ingests configured plugin-owned Hook metadata and schedules only confirmed per-board background history. No model invocation or native agent control.',
    inputSchema: obj({ boardId: str() }), annotations: readOnly },
  { name: 'team_create_board', description: 'Create a local workbench. Requires an approved plan by default. Use planRequired=false only for an explicitly freeform board. Supply the actual originating sessionId to bind it immediately. For user-approved automatic sync, set automaticHistory=true and confirmed=true; if identity is not yet known, registering the real lead UUID completes initialization automatically. Anonymous session metadata is never a thread UUID. Does not create any agent or thread.',
    inputSchema: obj({ title: str(), sessionId:str(), planRequired:{type:'boolean'}, automaticHistory:{type:'boolean'}, confirmed:{type:'boolean'}, nativeIdSource:{type:'string',enum:['host-env','public-thread-read','user-supplied']}, evidence:str(4000) }, ['title']), annotations: write },
  { name: 'team_bind_session', description: 'Bind a full native UUID; automaticHistory=true with confirmed=true also initializes this board scoped visible-text sync in the same call. Changing an existing root still requires exact previousSessionId, confirmRebind=true and user-reviewed old/new IDs and history isolation. Old sources are preserved. Never guess an ID.',
    inputSchema: obj({ boardId: str(), sessionId: str(), expectedRevision: revision, previousSessionId: str(), confirmRebind: {type:'boolean'}, automaticHistory:{type:'boolean'}, confirmed:{type:'boolean'}, nativeIdSource: {type:'string',enum:['public-thread-read','user-supplied']}, evidence: str(4000) }, ['boardId', 'sessionId', 'expectedRevision']), annotations: write },
  { name: 'team_archive_board', description: 'Archive or restore a workbench after explicit user confirmation of scope. This is reversible; it never deletes tasks, member records, transcripts or project files and does not stop agents.',
    inputSchema: obj({boardId:str(),expectedRevision:revision,action:{type:'string',enum:['archive','restore']},confirmed:{type:'boolean'}},['boardId','expectedRevision','action','confirmed']),annotations:write },
  { name:'team_observe_runtime',description:'Record an actual collaboration list_agents or wait_agent state for the exact recorded runtime path. Evidence and observation time are lead-relayed and not server-authenticated; stale observations cannot overwrite newer ones. resumeAvailable is only true when the lead actually sees the exact agent and has the supported followup tool.',
    inputSchema:obj({boardId:str(),memberId:str(),runtimeRef:str(300),sourceThreadId:str(),expectedRevision:revision,state:{type:'string',enum:['running','idle','completed','failed','cancelled','unknown']},observedAt:str(100),source:{type:'string',enum:['collaboration.list_agents','collaboration.wait_agent']},resumeAvailable:{type:'boolean'},evidence:str(4000)},['boardId','memberId','runtimeRef','sourceThreadId','expectedRevision','state','observedAt','source','resumeAvailable','evidence']),annotations:write },
  { name: 'team_report_member', description: 'Record a caller-reported member. An explicitly sourced native UUID for lead also establishes the first unbound board association; user-approved pending automatic sync then initializes. Child reports never bind the board and existing roots never change. Does not create, resume, or control a native agent.',
    inputSchema: obj({ boardId: str(), memberId: str(), name: str(100), parentId: str(), ...identityFields,
      workflowId: { type: 'string', maxLength: 200 }, tokenTotal: natural, durationMs: natural,
      status: { type: 'string', enum: ['unknown', 'working', 'idle', 'completed', 'blocked'] } }, ['boardId', 'memberId', 'name', 'status']), annotations: write },
  { name:'team_set_plan',description:'Store a user-approved plan as an immutable version before splitting work. Preserve each agreed operation, source, limits, preserve/forbidden items, rejected approaches with reasons, and acceptance criteria. Every criterion needs a stable ID. Supply approvedText verbatim from the agreed source. Each instruction must be a verbatim excerpt. Record approvalEvidence and source. First version uses expectedPlanVersion=0; amendments require the current version and a changeSummary. Does not create tasks or dispatch work.',
    inputSchema:obj({boardId:str(),expectedRevision:revision,expectedPlanVersion:natural,title:str(),source:str(4000),approvalEvidence:str(4000),approvedText:str(65536),decisions:{type:'array',minItems:1,maxItems:100,items:obj({id:str(32),instruction:str(16384),preserve:{type:'array',maxItems:50,items:str(2000)},forbidden:{type:'array',maxItems:50,items:str(2000)},rejected:{type:'array',maxItems:50,items:obj({approach:str(2000),reason:str(2000)},['approach','reason'])},acceptance:{type:'array',minItems:1,maxItems:50,items:obj({id:str(32),text:str(2000)},['id','text'])}},['id','instruction','preserve','forbidden','rejected','acceptance'])},changeSummary:str(4000),confirmed:{type:'boolean'}},['boardId','expectedRevision','expectedPlanVersion','title','source','approvalEvidence','approvedText','decisions','confirmed']),annotations:write},
  { name:'team_finalize_plan',description:'Accept the current approved plan only after every approved criterion is covered by a completed linked task with passing evidence for each assigned criterion.',
    inputSchema:obj({boardId:str(),expectedRevision:revision,expectedPlanVersion:natural,evidence:str(4000),confirmed:{type:'boolean'}},['boardId','expectedRevision','expectedPlanVersion','evidence','confirmed']),annotations:write},
  { name: 'team_create_task', description: 'Create a pending task. Under an approved plan, supply expectedPlanVersion and the exact scoped operation, link decisionIds and assign acceptanceScope criterion IDs. The frozen approved decision remains authoritative; never silently rewrite or omit it. A title is only a label. Creation does not dispatch work.',
    inputSchema: obj({ boardId: str(), title: str(), description: {type:'string',maxLength:16384}, expectedPlanVersion:revision, decisionIds:ids, acceptanceScope:{type:'array',maxItems:100,items:obj({decisionId:str(),criterionIds:ids},['decisionId','criterionIds'])}, blockedBy: ids }, ['boardId', 'title']), annotations: write },
  { name: 'team_update_task', description: 'Update a shared task with expectedRevision. Plan-linked task scope edits require expectedPlanVersion, explicit confirmation, a change summary and a full remapping to the current approved plan; plan tasks with execution history cannot be edited. A failed review saves its evidence without completing the task. actorId declares a workflow role, not host identity.',
    inputSchema: obj({ boardId: str(), taskId: str(), expectedRevision: revision, actorId: str(),
      action: { type: 'string', enum: ['claim', 'release', 'complete', 'reopen', 'edit', 'set_dependencies', 'reassign', 'delete'] },
      ownerId: { type: 'string', maxLength: 200 }, title: str(), description: {type:'string',maxLength:16384}, blockedBy: ids, expectedPlanVersion:revision, decisionIds:ids,
      acceptanceScope:{type:'array',maxItems:100,items:obj({decisionId:str(),criterionIds:ids},['decisionId','criterionIds'])},
      acceptanceChecks:{type:'array',maxItems:200,items:obj({decisionId:str(32),criterionId:str(32),status:{type:'string',enum:['pass','fail']},evidence:str(2000)},['decisionId','criterionId','status','evidence'])},
      changeSummary:str(4000),confirmed:{type:'boolean'} },
    ['boardId', 'taskId', 'expectedRevision', 'actorId', 'action']), annotations: { ...write, destructiveHint: true } },
  { name: 'team_request_execution', description: 'Request native execution through the lead. Use instructions for additional directions within the agreed task scope. Starts no agent; the lead must use actual host collaboration tools and record their returned reference.',
    inputSchema: obj({ boardId: str(), taskId: str(), expectedTaskRevision: revision, instructions: str(16384), parentMemberId: str(), workflowId: str() },
      ['boardId', 'taskId', 'expectedTaskRevision']), annotations: write },
  { name: 'team_record_execution', description: 'Record a real lead spawn receipt, worker start/result, or parent-collected result. These are reported observations, not authenticated runtime telemetry. Never invent runtimeRef or success. For an approved plan, confirm must report passing evidence for exactly every acceptance criterion frozen into this run.',
    inputSchema: obj({ boardId: str(), runId: str(), expectedRevision: revision,
      action: { type: 'string', enum: ['dispatched', 'running', 'report_result', 'confirm', 'fail'] },
      ...identityFields, memberName: str(100), result: str(16384),
      artifacts: { type: 'array', items: str(500), maxItems: 30 },
      acceptanceChecks:{type:'array',maxItems:200,items:obj({decisionId:str(32),criterionId:str(32),status:{type:'string',enum:['pass','fail']},evidence:str(2000)},['decisionId','criterionId','status','evidence'])} },
      ['boardId', 'runId', 'expectedRevision', 'action', 'evidence']), annotations: write },
  { name: 'team_record_workflow', description: 'Record an actual caller-owned workflow/run group, with source evidence and revision. This groups agents visually and does not replace their actual parent relationships or start any work. Use expectedRevision=0 for a new group.',
    inputSchema: obj({ boardId: str(), workflowId: str(), title: str(), parentMemberId: str(), expectedRevision: natural,
      status: { type: 'string', enum: ['unknown', 'running', 'completed', 'failed', 'cancelled'] }, evidence: str(4000) },
      ['boardId', 'workflowId', 'title', 'parentMemberId', 'expectedRevision', 'status', 'evidence']), annotations: write },
  { name: 'team_append_record', description: 'Append an explicitly agent-reported, user-visible work record, not a native transcript. Use a unique recordId for idempotent retry. Do not collect hidden reasoning, credentials, or private session files. All content stays labeled reported.',
    inputSchema: obj({ boardId: str(), nodeKind: { type: 'string', enum: ['member', 'workflow'] }, nodeId: str(), recordId: str(),
      role: { type: 'string', enum: ['user', 'assistant', 'tool', 'note'] }, text: str(16384), evidence: str(4000), observedAt: str(100) },
      ['boardId', 'nodeKind', 'nodeId', 'recordId', 'role', 'text', 'evidence']), annotations: write },
  { name: 'team_read_records', description: 'Page recorded work observations, relayed public-host snapshots and execution receipts for one node. Does not directly read native threads or private host sessions/databases. Complete-native access is explicitly distinguished from stored bounded snapshots.',
    inputSchema: obj({ boardId: str(), nodeKind: { type: 'string', enum: ['member', 'workflow'] }, nodeId: str(), after: natural, limit: { type: 'integer', minimum: 1 } },
      ['boardId', 'nodeKind', 'nodeId']), annotations: readOnly },
  { name:'team_sync_native_history', description:'Read and save one bounded visible-message page directly via public app-server thread/turns/list. Exact bound root, member UUID and fresh parent metadata required; never resumes a thread or sends a main-chat message. Older-page cursors must refer to an existing direct page of this same binding. No private host files, reasoning or tool bodies.',
    inputSchema:obj({boardId:str(),memberId:str(),expectedNativeId:str(),beforeRecordId:str()},['boardId','memberId','expectedNativeId']),annotations:write },
  { name: 'team_import_thread_page', description: 'Relay a bounded page actually returned by the public codex-app-tools.read_thread host tool for an explicitly bound member. Starts no model and calls no host API itself. Exact threadId binding required. Import selected visible messages/status/tool summaries, never reasoning or credentials. Snapshots remain marked agent-relayed, paginated/possibly truncated, not complete native transcripts.',
    inputSchema: obj({ boardId:str(), memberId:str(), recordId:str(), threadId:str(), hostId:str(), readAt:str(100), cursor:str(16384), nextCursor:str(16384), evidence:str(4000),
      turns:{type:'array',maxItems:5,items:obj({id:str(),status:str(100),items:{type:'array',maxItems:50,items:obj({id:str(),type:{type:'string',enum:['userMessage','agentMessage','commandExecution','fileChange','functionCallOutput','turnStatus']},text:str(8000)},['id','type','text'])}},['id','status','items'])} },
      ['boardId','memberId','recordId','threadId','readAt','evidence','turns']), annotations:write },
  { name:'team_bind_agent_activity',description:'Resolve and register one recorded child using exact subAgentActivity path/UUID items relayed from its recorded spawning parent. Does not read host history itself. Never substitutes another parent or guesses a UUID. Returns nextRead only after unique mapping; missing/ambiguous/unavailable sources are stored as visible resolution states.',
    inputSchema:obj({boardId:str(),memberId:str(),expectedRuntimeRef:str(300),sourceThreadId:str(),sourceHostId:str(),spawnCallId:str(),unavailableReason:str(2000),
      activities:{type:'array',maxItems:200,items:obj({id:str(),type:{type:'string',enum:['subAgentActivity']},agentPath:str(300),agentThreadId:str(),kind:str(100)},['id','type','agentPath','agentThreadId','kind'])}},
      ['boardId','memberId','expectedRuntimeRef']),annotations:write }
];
export function dispatch(store, name, args = {}, context = {}) {
  const tool = tools.find(t => t.name === name);
  if (!tool) throw new BoardError('TOOL_NOT_FOUND', 'Unknown tool');
  validate(tool.inputSchema, args);
  let board;
  switch (name) {
    case 'team_get_request': return getRequest(store,args);
    case 'team_set_history_sync': return configureAutoHistory(store,args);
    case 'team_request_host_action': return requestHostAction(store,args);
    case 'team_record_host_action': return recordHostAction(store,args);
    case 'team_panel': case 'team_snapshot': {
      const boardId = args.boardId ?? store.selectedBoard(context.anonymousSession);
      if (name === 'team_panel' && args.boardId) store.selectBoard(context.anonymousSession, args.boardId);
      let nativeEvents = { enabled: false, state: 'disabled', applied: 0 };
      if (boardId) {
        store.initializeHistory(boardId);
        try { nativeEvents = syncNativeEvents(store, boardId); }
        catch { nativeEvents = { enabled: !!store.nativeEventJournal, state: 'error-reading-local-hook-journal', applied: 0 }; }
      }
      const nativeTopology = boardId ? syncNativeTopology(store, boardId) : { state: 'unbound' };
      const selected = boardId ? store.view(boardId) : null;
      ensureAutoHistoryWatch(store);
      if(boardId)scheduleAutoHistory(store,boardId);
      return { boards: store.list(), archivedBoards: store.list({includeArchived:true}).filter(b=>b.archivedAt), board: selected?.archivedAt ? null : selected,
        nativeEvents,
        nativeTopology,
        nativeAutoHistory:autoHistoryStatus(store,selected),
        conversationAssociation: store.sessionHash(context.anonymousSession) ? 'anonymous-host-session' : 'not-provided' };
    }
    case 'team_create_board': board = store.create(args.title, args); break;
    case 'team_set_plan': return store.setPlan(args.boardId,args);
    case 'team_finalize_plan': return store.finalizePlan(args.boardId,args);
    case 'team_bind_session': board = store.bind(args.boardId, args.sessionId, args.expectedRevision, args); break;
    case 'team_archive_board': {
      board = store.archive(args.boardId,args.expectedRevision,args.action,args.confirmed);
      if (args.action === 'restore') store.selectBoard(context.anonymousSession,board.id);
      return {boards:store.list(),archivedBoards:store.list({includeArchived:true}).filter(b=>b.archivedAt),board:args.action==='archive'?null:board};
    }
    case 'team_report_member': board = store.reportMember(args.boardId, args); break;
    case 'team_observe_runtime': board = store.observeRuntime(args.boardId,args); break;
    case 'team_create_task': board = store.createTask(args.boardId, args); break;
    case 'team_update_task': board = store.updateTask(args.boardId, args); break;
    case 'team_request_execution': board = requestExecution(store, args); break;
    case 'team_record_execution': board = recordExecution(store, args); break;
    case 'team_record_workflow': board = recordWorkflow(store, args); break;
    case 'team_append_record': return appendRecord(store, args);
    case 'team_read_records': return readRecords(store, args);
    case 'team_sync_native_history': return syncNativeHistory(store,args);
    case 'team_import_thread_page': return importThreadPage(store,args);
    case 'team_bind_agent_activity': return bindAgentActivity(store,args);
  }
  if (name === 'team_create_board') store.selectBoard(context.anonymousSession, board.id);
  return { boards: store.list(), archivedBoards:store.list({includeArchived:true}).filter(b=>b.archivedAt), board,
    nativeAutoHistory: board ? autoHistoryStatus(store,board) : undefined };
}
export function callTool(store, name, args, context) {
  try {
    const result = dispatch(store, name, args, context);
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
  } catch (e) {
    if (!(e instanceof BoardError)) console.error('[team-workbench] Internal operation failed:', e.message);
    const error = { code: e instanceof BoardError ? e.code : 'INTERNAL_ERROR', message: e instanceof BoardError ? e.message : 'Local storage operation failed' };
    return { isError: true, content: [{ type: 'text', text: JSON.stringify(error) }], structuredContent: { error } };
  }
}
