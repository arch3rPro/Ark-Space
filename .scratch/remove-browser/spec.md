# Remove Browser module

## Goal
Remove ArkSpace's owned Firecrawl Browser module while preserving Web retrieval, Research, Monitor, Site Monitor, Firecrawl credentials, generic MCP, and existing user data.

## Baseline
- Branch: `refactor/remove-browser`
- Base: `779e6f4083b0098447c5e212288210d253bb2797`
- Release baseline: `0.4.0`
- Browser sessions in the production state at implementation start: `0`
- Monitors in the production state: `0`
- Site monitors in the production state: `0`

## Delete
- Browser Skill and plugin entries
- `arks browser` commands
- `browser.open`, `browser.snapshot`, `browser.interact`, `browser.status`, `browser.close`
- Firecrawl Browser provider and Browser ownership state
- Browser protocol types, schemas, fixtures, tests, and current documentation

## Preserve
- Firecrawl Web capabilities and Site Monitor
- Firecrawl credential references and key management
- Monitor and Site Monitor ownership
- Generic MCP stdio and `arks invoke`
- Historical configuration fields, where they can be read without activating retired tools
- Historical ADR and research evidence with retired status

## Constraints
- No production credential deletion
- No publication or push without a separate release authorization

## Acceptance
- Active capabilities reduce from 42 to 37
- Skills reduce from 9 to 8
- Browser schemas are absent from generated output
- Browser CLI and MCP calls fail as unsupported without network access
- Firecrawl Web and Site Monitor remain operational
- Old settings load safely and retired Browser settings never register tools
- Targeted tests, package checks, host checks, and setup checks pass
