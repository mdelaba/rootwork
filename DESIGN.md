# Rootwork: design

You are the roots of one tree. Growing the tree is the goal.

## Core loop
1. Cutaway 3D soil block under a tree. Click soil cells to grow roots.
2. Buried water pockets and mineral veins feed the trunk when a root reaches them.
3. Trunk growth produces sap (currency). Spend it on roots and upgrades.

## Difficulty (not easy)
- Root cost rises steeply with depth and with total network size.
- Water pockets deplete and refill slowly. Reach is not enough; throughput is limited per root segment.
- Rocks block growth until the matching upgrade is bought.
- Rot spreads along roots each tick. Cutting a branch stops it but loses that branch's income and refunds nothing.
- Rival roots race to the same water and take it if they arrive first.
- Seasons: dry seasons cut water flow, so weak branches starve and must be chosen between.
- Upgrades are expensive, few, and some are mutually exclusive.
- Losing: untreated rot can drop the tree back one growth stage.

## Upgrades
Rock-dissolving tips, fungal partners (link nearby minerals), taproot (deep crystal veins), rot resistance, drought storage.

## Progress
Tree above ground grows sapling to full canopy in stages. Final stage = win.

## Look
Low-poly diorama block, layered stylized soil, glowing roots, real tree models (Quaternius/Kenney), WorldEnvironment, shadows, particles, SFX.

## Camera
Fixed orbiting 3D view of the cutaway block, mouse click to grow/cut.
