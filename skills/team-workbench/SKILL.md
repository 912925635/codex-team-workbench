---
name: team-workbench
description: Use to set up or manage Team Workbench, register an agreed plan, hand work across models or sessions, or track native subagents and results on its board. Ordinary planning or editing without a workbench request does not trigger this skill.
---

Use the plugin's MCP tools to keep a persistent shared task board. Opening or
using this skill alone does not authorize additional subagents or changes to host
configuration. Follow the user's task scope and host delegation rules.

For a panel protocolVersion 3 request, start with the compact request protocol
below instead of listing/loading whole boards. Ordinary UI refreshes and direct
history reads require no lead response.

1. Call `team_snapshot` to list boards. Select the board explicitly associated
   with the current task; do not silently pick the latest board belonging to
   another conversation. For a new workbench, establish the originating main
   conversation's exact UUID from its own trusted host context or an exact public
   read. Pass it as `sessionId` to `team_create_board`, with its source/evidence.
   New boards require a plan by default. Use `planRequired:false` only for an
   explicitly freeform board without settled requirements.
   When the user requests or confirms automatic visible-text synchronization,
   also pass `automaticHistory:true, confirmed:true`: creation completes binding
   and sync together. If identity is not yet available, the same explicit opt-in
   can wait for the lead identity; never substitute anonymous metadata or another
   conversation's UUID.
2. Open `team_panel` with the chosen `boardId` when the host supports the view.
   Without a view, all task tools remain usable and return structured data.
3. Register the agreed work as described below before scheduling it. Use concise
   titles for navigation and dependency IDs for ordering. A blocked task cannot be
   claimed or completed. Assignment records responsibility; it does not dispatch
   work or establish native agent identity.
4. If a real, authorized collaborator already exists, use its explicitly known
   identifier with `team_report_member`. This is a **reported** record, not native
   discovery. Do not invent a worker, agent ID, thread ID, running state, thread
   URL, or resumability. Record `unknown` when the state is unknown.
   Register the actual main `lead` UUID before dispatching children. An explicitly
   sourced `host-env`, `public-thread-read`, or `user-supplied` lead identity now
   completes an unbound board's first association; a previously confirmed pending
   automatic-sync choice is enabled at the same time. Child reports cannot bind
   the board. Do not use an inherited worker environment as the main identity.
   Never finish setup with a known lead UUID but an unbound workbench. Existing
   unbound boards can use `team_bind_session` with `automaticHistory:true,
   confirmed:true` after the user authorizes that board's synchronization. An
   identity association alone does not authorize visible-text collection.
5. Read a fresh snapshot before updating. Include `expectedRevision`, the task's
   revision, and `actorId`, the declared workflow member. On `STALE_REVISION`, read
   again, assess the new state and retry only if the intended action still fits.
   Roles are caller-declared conventions, not authenticated host permissions.
6. After checking the result against the recorded decisions, mark the task complete and report the outcome in the
   conversation. Member reports and task completion are separate facts.

## Preserve the agreed plan through handoff

The workbench is the durable record of decisions already reached. Never redesign,
compress or paraphrase an agreed plan while creating the board or dividing work.
Board preparation does not authorize editing the deliverable or starting agents.
Keep proposals, unresolved questions and rejected alternatives distinct from
approved decisions.

1. Before creating tasks, recover the latest agreed wording from the authorized
   conversation or designated source. Preserve exact operations, exceptions,
   quantities, locations, source versions, material to retain, exclusions and
   reasons for rejected alternatives. Keep the original comment numbers or assign
   stable decision IDs. Never invent a missing reason. If evidence is unavailable
   or decisions conflict, record only what is settled and leave affected work
   undispatched.
2. Save the decisions first with `team_set_plan`. Use `expectedPlanVersion:0`
   for the first plan; include a source identifying the
   conversation/source file and revision plus `approvalEvidence` that records the
   user's explicit approval.
   Copy the complete approved wording into `approvedText` verbatim, including
   boundaries and exceptions. For multiple sources, concatenate approved excerpts
   in order and identify their versions and locations in `source`. Never reconstruct
   the source from the proposed tasks. If the wording cannot be recovered, pause
   the affected work. Each decision needs a verbatim excerpt in `instruction`,
   explicit `preserve` and
   `forbidden` arrays, `rejected` entries pairing each rejected approach with
   its reason (use empty arrays when none applies), and `acceptance` entries
   with stable criterion IDs and exact observable checks. Set
   `confirmed:true` only when the user has already agreed to this plan or has now
   approved it. Do not ask the user to repeat settled decisions.
3. Read back the saved plan before creating tasks. Compare every saved decision
   and the saved `approvedText` with the settled source in both directions. If any instruction, exception,
   preservation rule, rejection or criterion is missing or changed, amend it
   through a new explicitly approved plan version before scheduling.
4. Split only after that check. On creation or scope edits, provide the checked
   `expectedPlanVersion`. Each plan-linked `team_create_task` needs a
   specific operation in `description`, exact `decisionIds`, and
   `acceptanceScope` mapping each linked decision to the criterion IDs this task
   owns. Do not rewrite those criteria. Split a decision across tasks by assigning
   its separate criterion IDs; every approved criterion must be assigned at least
   once. Dependencies and model assignment may change independently of this scope.
5. Review all tasks against the plan before dispatch: every decision and criterion
   must have coverage, and every task operation must fit the linked decisions.
   The approved decision is authoritative; the task description narrows the work,
   and execution `instructions` may add details only within it. If they conflict,
   stop and ask for resolution instead of choosing one or blending them.
6. A plan amendment requires an explicitly agreed new `team_set_plan` version,
   current `expectedPlanVersion`, and a truthful `changeSummary` naming what
   changed. Old tasks/runs retain their original versions. Rebuild affected tasks
   against the new plan; never silently edit a dispatched task.
7. Before marking a result accepted, compare the actual diff/artifact with each
   frozen criterion and record a specific evidence item for every criterion.
   `team_finalize_plan` succeeds only after every approved criterion has a
   completed linked task and passing evidence. Leave failed or unresolved criteria
   open; task completion is not an overall plan acceptance.

For example, “keep paragraphs 1–2 verbatim, add one citation after sentence 3,
rewrite only paragraph 4” belongs in the approved decision record with distinct
acceptance IDs. A task titled “improve the introduction” cannot replace any of it.

## Execute a requested task through the native lead

When the user asks to execute a task, or the panel posts `Execute Team Workbench
run ...`, complete this chain in the CURRENT conversation. A recorded assignment
alone is never a trigger to spawn work.

1. Read `team_snapshot` for the explicitly selected board. Locate the task and
   requested run. If no request exists, call `team_request_execution` with the
   current task revision and the user's bounded instructions. Check dependencies.
   For a plan-linked task, read the exact `team_get_request` result and use its
   immutable `scopeSnapshot`; stop if the task version is stale or its approved
   decisions, assigned criteria or scope are missing. For a legacy plan without
   approvedText, check the designated source directly before dispatch or
   continuation. Stop if that source is unavailable.
   Spawn only if the run is still `requested`. For an existing dispatched,
   running or reported run, collect/continue that actual worker as supported by
   the host; do not create another worker because a panel message was resent.
   A terminal run is not a new execution request.
2. Check that your host actually exposes native collaboration tools such as
   `spawn_agent`. If not, report the precise missing capability; leave the run
   requested or record failure. Do not start a separate Codex CLI/app-server as a
   fallback. Do not fabricate a child or tool receipt.
3. Use the host's real native spawn tool to delegate the bounded task. Preserve
   user model/sandbox/tool constraints. The child must share the same workbench
   MCP server/data root, receive boardId/runId and exact parentMemberId, and read
   the frozen request itself. Include the full approved decisions, preserved
   material, forbidden operations, rejected approaches with their reasons,
   scopeSnapshot.ancestors (every upstream task description and instruction),
   original scopeSnapshot.instructions, inheritedConstraints, task-local description
   and assigned criterion IDs in the prompt. The full approvedText supplies context,
   never permission to perform other tasks. The child may write only within that scope. If the prompt
   would omit it or conflict with it, do not spawn.
4. Only AFTER the host returns, call `team_record_execution` with action
   `dispatched`, its exact returned `runtimeRef`, a descriptive member name and
   evidence identifying the successful call. A canonical collaboration task path
   is a runtime reference, NOT a verified Desktop thread ID. Do not populate a
   guessed thread identifier. Parent-child relation and member state are reports.
   If the host exposes public history tools, run the automatic identity protocol
   below now. A missing history capability must not prevent the authorized work
   itself or be replaced with guessed identities.
5. The real child reads a fresh snapshot, records `running`, performs the work,
   validates it, then records `report_result` with the result, workspace-relative
   artifact references and actual command/outcome evidence. It returns its real
   final result to the lead. It MUST NOT confirm itself. Before `dispatched`, it
   waits for the lead instead of inventing the spawn receipt.
6. The lead collects the actual host result, reads/verifies the actual artifacts
   and relevant checks against every frozen decision and assigned criterion. For
   a plan-linked task, pass one `acceptanceChecks` entry per frozen criterion,
   each with its exact decisionId/criterionId, `status:"pass"` and concrete
   evidence, when recording `confirm`. Missing, failed or unsupported checks
   block completion. Record actual failed checks with status "fail" and evidence.
   ACCEPTANCE_FAILED on a valid failed review leaves the attempt in acceptanceHistory.
   Read it back before correcting and rechecking the work. Only a successful
   confirm marks the run succeeded and task completed.
   A worker report alone leaves it in progress. After all plan criteria pass,
   call `team_finalize_plan` with the evidence summary to accept the plan.
   Synchronize that actual child's visible history using the protocol below before
   ending the normal execution turn. If its mapping was not yet published at
   dispatch, this natural completion is one appropriate retry point; do not poll
   the model or create another agent. Record a precise blocker if still unavailable.
7. On spawn/execution/result failures, record `fail` with the observed reason.
   An assigned failed run releases its task for explicit retry. Never report
   success because a send operation was merely accepted. Refresh on revision
   conflicts; do not blindly retry a possibly executed spawn.

The panel requests execution through advertised `ui/message` support targeting
the active main conversation. It cannot call native spawn tools itself. If the
host lacks messaging, the user can ask the main conversation to execute the task.
If this conversation lacks the plugin's MCP tools but an explicitly authorized
shared data directory is known, the packaged `scripts/workbench.mjs` can call this
server over real stdio. Pass `--data` explicitly and a JSON request via `--request`
or stdin. This is a tool transport, not a new model process. Never guess a data
directory or open private Codex session stores to find one.

The MCP server does not execute native navigation or continuation itself.
An explicit panel request is relayed to the actual lead, which must use its
available supported host tools and persist an exact-target outcome receipt.
The recorded request alone does not grant those host capabilities.

## Multilevel sessions, workflows and readable work records

For EVERY real authorized spawn, including a worker's own child, preserve the
actual direct parent. The spawning agent uses its recorded member ID as
`parentMemberId` on `team_request_execution`; it must not default a grandchild to
`lead`. Pass the board/run IDs and this rule to the child. The returned execution
member ID identifies that child in the board. Existing real collaborators can
also be recorded through `team_report_member` with their exact `parentId` and
`runtimeRef`. Register the parent first. Do not create placeholder workers to
make a deeper tree appear populated.

`runtimeRef` is the exact host collaboration reference. Supply `nativeId` only
when an authorized source supplies the actual UUID for THAT agent, with
`nativeIdSource` and factual `evidence`. A canonical task path is not that UUID.
An inherited environment variable can refer to the outer task rather than the
child: never copy the parent's `CODEX_THREAD_ID` into a child's native identity,
and never equate anonymous plugin-session metadata with a native thread ID.
These bindings stay source-labeled reports until verified by a connected reader.

For an actual orchestrated workflow or user-authorized task group, use
`team_record_workflow` with its stable workflowId, actual owning parentMemberId,
status and evidence. New groups use expectedRevision=0; updates use the current
workflow revision. Workbench-owned grouping is not a claim that the host created
a native workflow. Pass workflowId when requesting its children, or associate
existing members through `team_report_member`. The group must belong to their
actual parent. Grouping never replaces their real parent relationship.

At useful milestones, `team_append_record` can persist a concise user-visible
work record for the exact member/workflow. Include unique recordId, role, actual
text and evidence; identical retry is idempotent. Record observed facts such as
work started, a relevant command/check outcome, or a result. Never persist hidden
reasoning, credentials, copied private session files or invented tool output.
This is an explicitly reported work log, NOT a complete native transcript.
`team_read_records` pages it without starting a model and also returns the node's
related execution receipts/results. Token and duration fields on member reports
require real observed values and evidence; omit them when unknown. Never infer
resumability from a successful task, a past observation or a running status.

The local app-server probe returned `thread not loaded` for the known task ID.
The separate public host `codex-app-tools.read_thread` tool did read that known
task. Its bounded pages can be relayed below; this does not establish a native ID
for a child whose only identity is a canonical runtime path. Do not resume/start
threads, scan private session directories/databases or use hidden APIs to fill
that identity gap. Complete native transcript access is not claimed.

## Synchronize a public host page when explicitly requested

The panel's `Read and synchronize one bounded Team Workbench host conversation
page` request asks the CURRENT lead to do a read, not to start an agent.

1. Read the named board/member. Its explicitly recorded nativeId must equal the
   requested threadId. If missing or ambiguous, report the missing mapping and
   stop this read. Do not equate `/root/...` with a UUID or bind a panel's anonymous
   ID to an unrelated execution task. HostId/cursor, when supplied, are exact
   previously returned metadata, not things to invent.
2. If actually available, call the public `codex-app-tools.read_thread` tool for
   ONLY that authorized thread, at most one turn, includeOutputs=false and
   maxOutputCharsPerItem=1000. Preserve an explicitly requested cursor/hostId.
   This tool is available to the lead; the MCP server cannot call it internally.
   If unavailable, report that precise boundary. Do not substitute private files.
3. Verify the returned thread.id exactly matches. Select returned visible message
   text or concise factual status/tool summaries. Omit ALL reasoning items,
   credentials and unrelated content. Preserve original item/turn IDs. If a
   message or output is truncated or summarized, say so in the evidence; never
   label a selected page a complete conversation.
4. Call `team_import_thread_page` with boardId/memberId, matching threadId,
   actual readAt, a unique recordId, source evidence and the selected turns/items.
   Copy returned hostId and nextCursor when present. Supported item types are
   userMessage, agentMessage, commandExecution, fileChange, functionCallOutput and
   turnStatus. Maximum five turns, fifty items per turn, 8000 characters per item,
   48KB total. If needed select fewer visible items and clearly state coverage.
   Retry an identical import with the same recordId; do not overwrite its content.
5. Report that the bounded page was synchronized. The node reader shows its source
   as a public-host snapshot relayed by the agent, not server-authenticated native
   history. The user may request the next older page using its saved nextCursor.
   Browsing stored records starts no model; requesting synchronization can use the
   main conversation's quota. Do not spawn new agents for this operation.

## Automatic identity and history-sync protocol v1

Compatibility fallback only: use this section for an explicitly requested
lead-assisted identity/history operation when direct backend access is missing.
It is not routine synchronization on every dispatch, completion or refresh.

Run this during normal dispatch/completion as above, or when the panel posts
`Synchronize Team Workbench member history v1`. The UI sends one request to the
active main conversation; no user needs to guess a child UUID.

Required lead tools: `team_snapshot`, `team_report_member`,
`team_bind_agent_activity`, `team_import_thread_page`, and public
`codex-app-tools.read_thread`. Check their actual availability. The MCP server
does not call host tools internally. Missing tools/history must be recorded as
an unavailableReason once, not retried indefinitely or replaced with a private
file/API. Sending another conversation a message is not part of this protocol.

1. Read the exact board/member. For a valid native UUID, proceed directly to
   its one-page read/import. Otherwise require the member's recorded runtimeRef
   and actual parentId; do not select another child to make the request succeed.
2. Establish the actual spawning parent's identity. Prefer its already recorded
   nativeId and source host. If missing, only that actual spawning conversation
   may record its own trusted context thread UUID through `team_report_member`,
   preserving its name/status/parent. Include actual source evidence and hostId
   when known. A same-thread Codex context ID may be used, but an inherited worker
   environment or a separate development/executor thread is NOT the ChatGPT
   main conversation's identity. If no trusted identity is available, call
   `team_bind_agent_activity` with expectedRuntimeRef/unavailableReason and stop.
   For nested children, use their recorded parent's UUID; never default to lead.
3. Read that exact parent's public history with `read_thread`, turnLimit=1,
   includeOutputs=false, maxOutputCharsPerItem=1000. Require returned thread.id
   to equal the recorded parent. In code mode, filter returned turn items by
   type===subAgentActivity and pass only id/type/agentPath/agentThreadId/kind;
   do not send reasoning or the whole transcript. Pass this array (including []
   for a real zero-result page), sourceThreadId and sourceHostId to
   `team_bind_agent_activity`, with the exact memberId/expectedRuntimeRef.
4. Let that tool perform matching and registration. Do NOT manually choose a
   candidate UUID: the code checks parent identity and exact path, rejects conflicts
   and requires a unique UUID. A previously recorded real spawnCallId can narrow
   ambiguous history; never invent one. The tool returns nextRead only on success.
   For not_found/ambiguous/blocked, report the saved reason and stop this sync.
   In particular, a zero-turn source must not be replaced with development-task
   history. Old workbench_smoke currently has this unresolved source limitation.
5. Call the public read tool with the returned nextRead object. Verify the child
   response's thread.id exactly matches nextRead.threadId. Import its selected
   visible messages/status/tool summaries via `team_import_thread_page`, following
   the bounds/source rules above. Pass returned hostId and nextCursor. Exclude all
   reasoning and clearly note truncated or omitted outputs. Complete the user's
   requested node, not a different demo child.
6. The node displays the latest saved visible conversation above older records.
   Request-more pages use the same bound child and exact cursor; no parent read
   or identity substitution is needed. An actual host read failure can be saved
   through unavailableReason when the child has a recorded runtimeRef. Preserve
   an already known UUID; a read failure does not mean the identity is false.

For later real grandchildren, register the direct parent and its mapping first.
At normal completion, synchronize only this authorized run's actual recorded
descendants in parent-first order. Do not scan other boards, historical unrelated
agents or every thread in the app. This is lead-mediated automation, not a hidden
runtime monitor, direct model control, native navigation or a complete transcript.

Optional lifecycle observation exists as a local-only example. It requires
explicit installation and trust in a supported locally orchestrated host. It is
unsupported for cloud orchestration with local execution. Do not install or trust
hooks, modify global config, read private session databases/transcripts, launch
another CLI agent, or access credentials to work around this boundary.

Explicitly bind a board with `team_bind_session` only when a correct session ID
has been supplied through an authorized source. The binding is unverified. Hooks
only observe events for explicitly bound boards; they do not prove continuous
liveness, nested ancestry, task success or availability for resumption.


## Explicit binding changes and reversible archive (0.4.1)

A short label is never a usable native thread ID. Obtain a full UUID from the
actual originating conversation or an exact public result; never guess a suffix
or substitute the developer task. The user can correct or change a binding.
Before calling team_bind_session to change an existing binding, show old/new IDs
and explain that previous members, executions and snapshots keep their original
source and are isolated from new-origin sync. Require the user's confirmation;
then pass exact previousSessionId, confirmRebind=true, evidence and the latest
revision. Do not change the user's real binding merely to test this feature.
Old member IDs become history-only; register new members for new-origin runs.
Old stored records remain readable. A request to add this feature is not a request
to apply a binding change or archive a real board.

The UI offers 归档工作台, a reversible hide action, and 已归档工作台 to restore.
team_archive_board requires explicit user confirmation and expectedRevision.
It never deletes tasks, member/history records, chat threads or project files,
and never stops agents. Do not archive any real board during testing.


## Explicit native navigation request

The primary 打开对应子代理会话 button requests ui/open-link directly and does
not ask the lead. Handle only the explicitly labeled 请求主会话打开 fallback.
For that explicit request, verify that the supplied full UUID is
still the selected member's binding. If codex-app-tools.navigate_to_codex_page
is available, call it once with that exact threadId and report the result. If it
is unavailable or returns an error, say so; never infer a different UUID, send a
message to the child, or claim a request proves the user saw the destination.


## Native runtime observations and explicit continuation

For an execution you actually started, use collaboration.list_agents to look up
the exact returned runtimeRef. If that native tool is available, record its
actual running/idle/completed/failed/cancelled state through team_observe_runtime,
using the current board revision, exact path, exact recorded spawning parent UUID as sourceThreadId, source, current observation time
and factual evidence. Only the actual spawning parent conversation can supply this observation; if its trusted UUID is missing or does not match, stop. Set resumeAvailable only if that exact agent is present
and the host actually exposes supported collaboration.followup_task or the
appropriate send_message for a running agent. Record unknown and false when
capabilities are unavailable; do not infer resumability from task completion.
When native Hook ingestion is enabled, let callbacks drive lifecycle state;
do not poll models or issue repeated lead sync prompts. Refresh collaboration
capability only at an explicit action or a natural execution checkpoint.
Without native Hook ingestion, report actual completion, failure or cancellation
when collecting the authorized result. If you cannot refresh, stop: the panel expires the
observation after two minutes and will stop the animation automatically. The
MCP server cannot poll native tools; this is real lead-relayed observation, not
a continuously authenticated monitor. Do not spawn agents solely to animate it.

If the user explicitly submits a panel continuation, refresh the board and use
collaboration.list_agents to verify that this is the actual spawning parent with the exact recorded parent UUID, and verify the exact runtimeRef belongs to this run and
is still present. Use the supported collaboration.followup_task for an idle or
completed agent; use supported send_message only when appropriate for a running
agent. Do not send direct app-server input to V2 children, substitute another
thread, or report success before the tool result. Record the actual observed
outcome via team_observe_runtime, retaining evidence and time. If the tools or
agent are unavailable, report the specific limitation; do not create another
agent. The input text and exact runtimeRef are supplied by the panel request.


## Native state and exact host-action receipts (development 0.5.1)

When team_snapshot reports nativeEvents enabled, native lifecycle state comes from the plugin-owned journal. Do not poll models or overwrite it with a guessed running/completed state. A lifecycle stop ends a turn; task success still needs actual result collection. Expired running evidence remains unconfirmed, not completed.

For a UI navigation/continuation request carrying actionId, nativeId and expectedRevision, use only that exact current board/member target. Navigation uses the supported native host navigation tool. Record succeeded through team_record_host_action only after navigated=true; delivery of ui/message is merely sent, not success or visual certification. Missing capability and real failures must be recorded as failed with their reason.

For continuation, verify the current exact spawning parent UUID and runtime path, and an actual recent collaboration observation. Use supported followup_task or send_message for the same agent, never direct V2 app-server input or a substitute agent. Record the real receipt with the action's exact ID/UUID/revision. If the current chat is not the actual spawning parent, do not pretend continuation succeeded.

Public native parent metadata may establish an exact parent/child chain. A shared session alone must not create a tree edge. Do not overwrite metadata-verified parentage with a caller report. Initial workbench request instructions and reported results remain separate from the bounded visible conversation pages; never call them the full native transcript.

A verified public parent/path permits an explicit check-and-continue request even
when Hook observations cannot establish resumability. This is not authorization
to assume the agent exists: first use list_agents in the exact spawning parent.
If absent (including after the parent runtime was reloaded), record failed with
the concrete reason and do not create a substitute. Before a succeeded receipt,
record the fresh exact-parent capability observation after the actual operation.


## Compact requests and direct panel actions (development 0.5.2)

Do not respond to an ordinary refresh, record read or direct-link request with a
new model operation. The panel performs these calls itself. In particular:

- `team_sync_native_history` directly reads one visible page through the existing
  public app-server after checking exact bound UUIDs and the full parent chain.
  No lead message is required. It saves only selected user/agent text, with
  pagination and truncation labels. A direct-read error must not cause an
  automatic lead-message fallback or a read of the parent instead of the child.
- `ui/open-link` is capability-negotiated. Its positive response is `accepted`,
  not visible navigation certification. Never promote that to `succeeded` or
  bypass a denied scheme using an OS launch, private IPC or browser automation.
- Only an explicitly labeled lead action sends a main-chat message. Do not
  attempt native spawn/continuation merely because a task was assigned.

A protocolVersion 3 execution request contains boardId and runId. First call
`team_get_request` with kind=`execution` and requestId=runId. The frozen
approved plan decisions, preserve/forbidden rules, rejected approaches with
their reasons and assigned criterion texts
are authoritative. The task description narrows the operation; request.instructions
are supplemental. If either conflicts with the snapshot or expands it, stop and
report the conflict rather than reconciling or rewriting the plan. Check the
task/request revision and exact parent identity. Do not fetch unrelated board or
history content just to find the task body. Continue the existing native
dispatch/result/criterion-confirmation protocol with actual supported tools.

When that response reports backendSync.directHistoryAvailable, do not read the
parent/child chat repeatedly to maintain the panel. Record only actual dispatch,
agent references and task-result receipts needed for the requested work. Native
Hooks supply lifecycle IDs; the backend validates public ancestry and reads
bounded visible history. The older v1 lead history procedure is an
explicit fallback for unavailable direct identity/history access, not a mandatory
step on every dispatch/completion or refresh. Never enable automatic content
collection merely because Hooks are trusted: team_set_history_sync requires
explicit confirmation for its exact board root.

A protocolVersion 3 continuation contains boardId, actionId and nativeId. Call
`team_get_request` with kind=`host-action` and requestId=actionId, then verify the
returned UUID equals the request. For a continuation, preserve the original
execution's frozen `scopeSnapshot`, including all ancestors and the original
instructions. Stop on expired requests or superseded plans. New instructions cannot widen
or rewrite it. Instructions and current revision are stored there. The UI can
message only the active main chat; it cannot target an arbitrary parent. If this
chat is not the exact recorded spawning parent, record failed
with the actual capability/source reason. Do not forward to another conversation,
create a substitute, or directly input to V2 children. Record the fresh actual
parent/agent observation and supported-operation receipt before any success.

Navigation fallback requests may still use protocolVersion 2. Resolve the exact
action through `team_get_request`; do not assume expectedRevision from an old
message is current. Only a real navigation tool receipt can succeed. The button
already labels that requesting the lead sends one message.
