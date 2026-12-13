# Changelog

## 0.5.10 — preserve the agreed wording through handoff

- Default new boards to approved plans. Keep existing freeform boards usable.
  The panel supports registration, amendments, failed checks and final acceptance.
- Store the approved text, require verbatim decision excerpts, and check the
  plan version when creating or remapping tasks.
- Preserve upstream task descriptions, instructions and constraints across
  generations. Recheck coverage and version at handoff. Invalidate old resumes.
- Enforce the same plan requirements for manual work and native requests.
  Protect active tasks and accepted evidence from deletion. Allow stranded
  legacy requests to be closed as failed and freeform tasks to be corrected.

## 0.5.9 — approved-plan fidelity and scoped execution

- Store agreed decisions as versioned plan records with explicit preservation,
  forbidden-operation, rejected-approach reasons and stable acceptance-criterion
  entries.
- Allow agreed-plan workbenches to require a registered plan before tasks or
  executions; plan registration enables this guard automatically.
- Require plan-linked tasks to reference exact decisions and criterion IDs.
  Show approved decisions and criterion coverage in the panel.
- Freeze plan, task scope and criterion text into each execution request.
  Prevent task-scope edits after any run and require confirmation plus a change
  record for edits before dispatch.
- Block dispatch until every criterion in the active plan is mapped to a current
  task. Prevent edits to completed plan tasks until reopened, and archive the
  prior acceptance evidence when reopening.
- Prevent nested agents from adding decisions or criteria outside their exact
  active parent run. Carry the originating scope into explicit continuations.
- Require criterion-by-criterion passing evidence before task completion and
  full criterion coverage before accepting the plan.

## 0.5.8 — board activity notices

- Hide the notice when the selected workbench has no recent member activity or synchronization issue.
- Show the member and time for a start, stop or successful history read. Clear routine activity after two minutes and show the reason for a failed read.
- Clear the previous board’s notice when switching boards.

## 0.5.7 — session binding and automatic history

- Restore the workbench identified by the opened card and ignore late responses that would replace a more recent selection.
- Persist confirmed synchronization requests while the lead identity or history reader is unavailable. Resume setup when the missing information becomes available.
- Verify native parent chains using either the direct parent UUID or the UUID in the public spawn metadata. Conflicting identities still block the read.

## 0.5.6 — interactive canvas and task console

- Add canvas zoom, fit, 100% reset and background drag panning. Keep pan and zoom
  across refresh and collapse; preserve actual agent-parent and display-group semantics.
- Distinguish ordinary members, workflow groups and Hook-source observations with
  shared shape markers. Use neutral hierarchy lines and restrained hover/focus edges.
- Add a Bento task overview with completion values derived from saved task status,
  section navigation and activity cards that animate only when new records arrive.
- Refine light/dark layouts, narrow-screen controls, long-reference tooltips and
  keyboard/reduced-motion support. Keep the existing UI/tool security boundaries.
- Version the MCP/UI resource as 0.5.6 and carry a matching UI revision in both MCP
  declarations so the host can detect updated startup definitions. Cached old
  connections may need a normal plugin refresh; reopening a card alone is insufficient.
- Retain all 0.5.5 synchronization initialization fixes, standard reviewable Hooks,
  exact-identity checks and the existing data-directory resolver.
- Linux release validation: 143 tests passed, two Windows-only checks skipped,
  zero failures. The public package passed the source privacy review.
- Publish an installable ZIP and SHA256 checksums through GitHub Releases. Source
  publication does not install the package or change any host's Hook trust.

## 0.5.5 — workbench synchronization initialization

- Create a workbench with an exact originating UUID and confirmed automatic
  history choice in one operation; a confirmed pending choice completes when
  the explicitly sourced lead identity is registered.
- Establish the first association from an explicitly sourced lead UUID, without
  silently opting into content collection. Child reports cannot bind the board,
  existing roots cannot change silently, and disabling/cancelling stays effective.
- Give unbound workbenches a setup entrypoint and a visible pending state instead
  of an unexplained disabled switch. Keep manual-only creation available.
- Run cached native reader subprocesses from a stable home directory, so cache
  pruning cannot leave them inheriting a deleted working directory.
- Recover watcher status after a later successful refresh and expose bounded
  current failure details. Preserve exact-parent checks, history limits, data
  schema, plugin identity and normal Hook trust review.
- Add initialization, cancellation, scope, UI and deleted-working-directory
  regressions. Retain the standard bundled Hook declarations; no private host
  paths, data, trust records or machine-specific deployment settings are included.
- Standard Linux release validation: 142 tests passed, two Windows-only checks
  skipped, zero failures; all 87 public source files passed privacy review.

## 0.5.4 — Linux native read adapter

- Register Linux readers instead of restricting native history to Windows.
- Use the existing Unix control socket with a cached, dependency-free Node helper;
  retain exact-parent checks, bounded visible text and cancellation.
- Report plugin context, socket, permission and RPC conditions separately from
  Hook journal configuration. No server settings, data or installation changed.
- Add protocol/Hook fixtures and a Linux-only default-reader test. Actual Linux
  server and installed UI acceptance remain pending; this source is not deployed.

## 0.5.3 — inline history-card preference

- Prefer inline display for model-invoked workbench cards so a history-card
  remount does not request fullscreen. Keep fullscreen support and the manual
  thread entrypoint; the host chooses fullscreen for explicit entrypoints.
- Real stdio resource regression covers current/legacy URIs, repeated reads,
  unchanged CSP and entrypoint invocation with empty arguments. Actual desktop
  scroll/remount behavior remains unverified. Publication does not install the patch.
- Bump the plugin, MCP/UI versions and current resource URI together; older
  resource URI aliases remain compatible with a newly connected server.

## 0.5.2 — development snapshot, installed-host acceptance pending

- Direct public app-server visible-history reads for explicitly bound members,
  verified against their complete recorded/public parent chain before body access.
- Explicit per-root opt-in background journal watcher and asynchronous visible
  history jobs on native stop, with persisted event dedupe and shared SQLite job leases, one history helper per backend at a time,
  bounded retries and cancellation/rebinding guards. Existing boards remain off.
- Paginated one-turn snapshots, text limits, explicit partial coverage, repeat-read
  deduplication and atomic rejection when a board binding changes during a read.
- Runtime-event refresh and saved-record refresh call MCP directly with visible
  changed/unchanged/failure feedback; neither sends main-chat messages.
- Native navigation first uses advertised `openLinks` and `ui/open-link` with the
  exact `codex://threads/{UUID}` link. Host acknowledgment remains `accepted`,
  never visual success. Refusal never triggers a hidden message or OS fallback.
- Explicit lead-assisted navigation/history and native continuation are labeled;
  execution/continuation prompts carry request IDs rather than repeated task text.
  `team_get_request` returns only the exact saved request and required revisions.
- Existing source data, plugin identity and user styles preserved. Source publication
  does not update a running local instance, enable Hooks or grant host permissions.
- Keep the existing GitHub marketplace and plugin names; document branch tracking,
  marketplace refresh, installation and live connection reload as separate steps.

## 0.5.1 — development source snapshot

- Native metadata-only lifecycle journal ingestion and automatic local MCP refresh.
- PreModelRequest observations restore running state for same-agent continuation.
- Exact public parent metadata projection, grandchildren and source-labeled workflow groups.
- Exact-target navigation/continuation requests, actual-result receipts and visible failures.
- Check-and-continue requests avoid a separate manual capability-refresh step;
  successful receipts still require actual supported parent capability and operation evidence.
- Long running observations remain nonterminal when freshness expires.
- Exact UUID consolidation preserves task ownership and immutable work records.
- Metadata-reader compatibility when an old live connection's helper file is pruned.
- GitHub marketplace discovery at the repository root; portable and compatibility manifests
  declare three handlers for normal host review. Publishing does not enable them locally.
- Appearance, complete default prompt, upstream licenses and stable history retained.

Real native start/stop, same-child continuation, parent/grandchild relationships and a
135-second timer task were verified in one explicitly authorized scope. Source tests
use isolated synthetic data. The GitHub-installed desktop UI and its complete button flow
have **not** been accepted. This snapshot is not a completed stable release.
No private callbacks, thread IDs, transcripts or machine-specific evidence are published.

## 0.4.6 — previous public baseline

Persistent shared tasks, lead-mediated execution, reported session browsing,
partial visible-history relay and refresh feedback. Source baseline:
`3a66a9accb0a8ae9fb6dc54fefad1b45d5424d29`.
