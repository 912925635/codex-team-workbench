# UI and canvas (0.5.10)

The interface is implemented in the existing plain JavaScript and CSS. It adds no
React runtime, package dependency or external resource request.

## Board activity

An idle, bound workbench hides its status banner. Recent starts, stops and successful
reads show the member and time for two minutes. A failed read shows its reason until
it is resolved. Activity from another board does not appear in this banner.

## Canvas

The zoom toolbar provides zoom in/out, fit and 100% reset. A bounded viewport
keeps repeated fit operations stable. Drag empty canvas space with a mouse or
scroll on touch devices. Refresh and collapse retain the current view.

Circle markers identify ordinary member records, square markers identify workflow
groups, and diamonds identify Hook-source observations. Shape and labels remain
usable without color. A workflow is a display group; it does not start an agent
or replace its actual recorded parent. Hook session associations with an unknown
parent remain root nodes. Lines show display hierarchy rather than a complete
native invocation tree. Only fresh runtime observations drive the runtime effect.

## Task overview and activity

Task completion is calculated from recorded completed tasks divided by recorded
total tasks. It does not measure native-agent liveness. Empty boards display 0%.
Activity cards use saved events and play an entry effect only for new records;
first load and unchanged refresh do not replay it. Reduced-motion settings disable
these effects. Long references remain available in tooltips and node details.

## Approved plans and task coverage

Both the panel and MCP default new workbenches to requiring an approved plan.
Use **登记已收敛方案** to save the original approved wording, source and evidence.
Add verbatim decisions and their checks, then map each task to a current check.
Use **逐项验收** to record a failed check or a successful verification. Failed
reviews remain visible in the task history. **验收整个方案** becomes available
when every linked check passes. **修订方案** preserves the old record and
invalidates pending continuations. Registering or reviewing a plan sends no
message to the main conversation. In this mode, task
creation and execution stay blocked until the plan is registered. Users can
uncheck the option when creating an intentionally freeform task board.

The panel displays each approved decision, its preservation and forbidden rules,
rejected approaches with their reasons, and the criterion IDs assigned to
current-version tasks. Plan-linked tasks select
exact criterion IDs. Their execution requests freeze the decision and criterion
text; a continuation carries the source run's same snapshot. Task completion and
overall plan acceptance display separately.

## Update and cache behavior

This release names the UI resource `ui://team-workbench/panel/0.5.10` and declares
`TEAM_WORKBENCH_UI_REVISION=0.5.10` in the plugin's MCP definitions. Older UI resource
aliases remain supported. The MCP process keeps its startup UI to survive cache
pruning, so an existing connection can retain an old interface after files change.
A normal host plugin refresh must reload its component definitions and MCP
connection before reopening a panel. Reading a fresh global connection alone is
not evidence that a particular existing conversation has switched.

The plugin identity, data-directory resolver, task data and Hook definitions are
unchanged. Do not uninstall an existing instance or create a separate identity to
refresh the UI. Hook review remains the host's supported review flow.

## Design references

Information hierarchy was informed by [shadcn Admin](https://github.com/satnaing/shadcn-admin),
node presentation by [React Flow](https://github.com/xyflow/xyflow), activity motion
by [Magic UI](https://github.com/magicuidesign/magicui), and overview composition by
[React Bits](https://github.com/DavidHDev/react-bits). These are visual references;
this plugin does not include their React component implementations.
