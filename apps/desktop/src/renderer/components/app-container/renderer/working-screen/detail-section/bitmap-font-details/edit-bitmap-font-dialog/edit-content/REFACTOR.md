# Bitmap font editor refactoring plan

1. Record the workspace render count when changing the draft font size from 16 to 32 in the dialog test.
2. Compose workspace actions into editReducer. Stabilize section props and memoize the sidebars, individual sections and workspace. Verify a font edit leaves the workspace alone.
3. Move fill, outline and both shadow drafts into immutable reducer slices. Load applied values once per dialog and keep pattern decoding and Apply outside the reducer.
4. Move charset and image drafts into keyed reducer state. Replace pending callback registration with one explicit Apply All batch. Test validation, removal, selective apply and sibling identity.
5. Pass atlas and preview controls as separate props so panning one canvas skips the other. Verify both directions with render counters.

The dialog owns editable drafts and workspace controls. Applied project data, rendering resources and packing progress stay behind the existing engine and persistence APIs. Immediate edits such as global metrics update the applied model directly. Keep transient input composition, menus and accordion state local. Save continues to serialize applied settings only.

Run focused desktop Jest tests after each step, then the desktop suite, type check and repository lint. Render counts measure isolation in Jest. Use the production profiler for frame timing.
