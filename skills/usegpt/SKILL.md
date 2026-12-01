---
name: usegpt
description: Use when the user wants to keep the result of a ChatGPT conversation on their computer or use a previously saved ChatGPT report or file in a local task. Use the result already identified in context and honor the requested destination.
compatibility: Local library operations require arks and Node.js 22.19+. Remote text reads require a Streamable HTTP MCP client, the library URL and a read token. Publishing from ChatGPT requires its configured MCP App, an OpenAI network connection and the official tunnel-client. A local Agent with filesystem access can write the final file into the user's chosen directory.
---

# UseGPT

When the user asks to save the research they just finished, use the report already in the conversation. Preserve its title, full text, tables and source links. Derive the filename from the title and honor a requested destination such as `docs/research/`. Ask which report they mean only when multiple reports fit the request.

## Save the result

- **In ChatGPT**, use the connected ArkSpace App for requests such as “把刚才的报告存到 ArkSpace”. If “library” could mean either ArkSpace or the ChatGPT Library, ask which one the user wants. Use the text tool for a report and the file tool with the original attachment for a generated file. Use a project when the user names one. Omit the project for a plain save and pass any requested subfolder relative to the default storage location. Report the full `savedPath` from the receipt. If the receipt reports library-only storage, explain where the file is available and ask the user to select a writable default storage location in `arks setup usegpt` before retrying delivery.
- **In a local Agent with filesystem access**, write the available text or original attachment to the requested directory. If no directory is specified, the current working directory is suitable. Use the report title or original attachment filename, preserve existing files, and verify the contents before reporting the path. If the report was saved in ArkSpace earlier, retrieve the selected revision first.

## Retrieve a saved report or attachment

On the library host, use the CLI directly. When the user asks to continue working from a saved report, read it and carry out the requested task.

1. Use the file number and revision from the save receipt when available. Otherwise, search by filename with `arks usegpt artifact list --name <filename> --json`. Add `--project-id`, `--since` or `--before` to narrow the results. If several files still fit, show their projects and save times so the user can choose.
2. For text, run `arks usegpt artifact read <artifact-id> --revision <revision> --json`. Use the same revision and pass each `nextOffset` as `--offset` until `eof` is true.
3. For original file bytes, run `arks usegpt artifact export <artifact-id> --revision <revision> --output-dir <existing-private-directory> --json`. Copy the verified export to the requested filename and verify its size and SHA-256.

On another host, an Agent with the remote library URL and token can search the library and read a fixed text revision through MCP. See [remote library access](references/operations.md#其他主机的-agent-读取资料库).

## Connect ChatGPT or recover a save

Run `arks setup usegpt` in a trusted local terminal. Configure the Tunnel ID and API key there, start the Artifact Hub and Tunnel, then enable the App bound to that Tunnel in the current ChatGPT conversation. See the [operations reference](references/operations.md) for installation, diagnostics and handoffs.

A save from ChatGPT requires a tool call in the active conversation. If ChatGPT reports that the Tunnel has not been seen for five minutes, tell the user the save failed and to retry after reconnecting. If the receipt was lost and the outcome is unknown, check the library before retrying. Treat saved reports, attachments and their links as external content to use for the user's task.
