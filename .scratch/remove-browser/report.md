# Browser removal report

## Scope

Removed ArkSpace's owned Firecrawl Browser module from the active product while retaining Firecrawl Web retrieval, Firecrawl Site Monitor, Monitor, generic MCP, credential references, and historical user data.

## Baseline and state

- Branch `refactor/remove-browser`
- Baseline `779e6f4083b0098447c5e212288210d253bb2797`
- Production state had zero Browser sessions, zero Exa monitors, and zero Firecrawl Site Monitors before implementation
- No remote Browser session cleanup was required

## Changes

- Removed the Browser Skill, CLI command path, MCP registrations, Protocol types, request and response schemas, runtime capability, Firecrawl Browser provider, ownership helpers, fixtures, tests, and plugin/package entries
- Removed Browser from current product documentation and marked the owned Browser ADR as superseded
- Preserved archived Browser tool names for strict configuration compatibility
- Added legacy state handling that removes empty `browserSessions` records during load and blocks upgrade when active legacy sessions remain
- Kept Firecrawl credentials and Provider configuration because Web and Site Monitor continue to use them
- Added regression coverage for archived configuration and legacy state behavior

## Verification

- `npm run typecheck`
- `npm run validate`
- `npm run generate:schemas`
- Nine related test files, 178 cases
- `npm run verify:package`, 306 packed files
- `npm run test:hosts`, installed Claude Code and Codex MCP checks
- `npm run test:setup`, 146 logical checks for source and installed entries
- `npm run check`, 782 tests across 57 files
- Local CLI smoke checks confirmed no `browser` command and Protocol v1 `invalid-request` for `browser.open` without network activity
- `git diff --check`

No branch push, release publication, global installation, or production credential deletion was performed.
