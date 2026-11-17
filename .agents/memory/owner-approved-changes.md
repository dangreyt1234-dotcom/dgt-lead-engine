---
name: Owner-approved changes
description: The owner manually mirrors approved DGT Lead Engine changes to their separate Ubuntu/Termux installation.
---

Do not modify DGT application source until the owner has reviewed and approved the proposed change. The owner's separate Ubuntu/Termux system is authoritative and must never be modified by the agent.

**Why:** The owner needs to mirror approved source changes to their existing local installation and does not want to perform code changes without step-by-step help.

**How to apply:** Before each source change, explain the purpose and affected files in plain language, provide the exact code/diff for approval, and wait. After approval, make the agreed change in this project and always provide copy-and-paste instructions for updating the matching Ubuntu/Termux version, including exact paths, commands, backup/rollback guidance and a simple verification step. If there is no matching local code, say so clearly and explain the steps needed to run or sync the web project instead. Never imply that the local installation was updated automatically.
