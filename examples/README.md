# Warp for agents

Agents use Warp with an API key. Make one on your account page (or `POST /api/keys` while signed in).
The key is shown once. It acts as your wallet: it can spend your credit.

## Example agent

`examples/agent.ts` lists GPUs, estimates a job, rents the cheapest card that fits with a 10-minute cap,
waits until it runs, prints the URL, keeps it 60 seconds, stops it and prints the spend.

```sh
WARP_URL=http://localhost:3210 WARP_API_KEY=warp_... npx tsx examples/agent.ts
```

## MCP server

Tools: `list_gpus`, `estimate_job`, `get_account`, `rent_gpu`, `check_machine`, `stop_machine`,
`place_limit_order`, `list_orders`, `cancel_order`, `extend_limit`.

`rent_gpu` and a filled limit order charge credit by the second from when the machine answers.
`rent_gpu` always needs a time limit (`capMinutes`) or a spending limit (`capUsd`). Every other tool is free.

### Claude Code

```sh
claude mcp add warp --env WARP_URL=http://localhost:3210 --env WARP_API_KEY=warp_... -- npx tsx /path/to/warp/mcp/server.ts
```

Or put this in `.mcp.json` at the root of a project:

```json
{
  "mcpServers": {
    "warp": {
      "command": "npx",
      "args": ["tsx", "/path/to/warp/mcp/server.ts"],
      "env": { "WARP_URL": "http://localhost:3210", "WARP_API_KEY": "warp_..." }
    }
  }
}
```

### Claude Desktop

Add the same block to `claude_desktop_config.json`
(macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`), then restart Claude Desktop:

```json
{
  "mcpServers": {
    "warp": {
      "command": "npx",
      "args": ["tsx", "/path/to/warp/mcp/server.ts"],
      "env": { "WARP_URL": "https://your-warp-site", "WARP_API_KEY": "warp_..." }
    }
  }
}
```

### Remote (Streamable HTTP)

The same tools are at `POST /api/mcp` on the Warp site. Send your key as `Authorization: Bearer warp_...`.

```sh
claude mcp add --transport http warp https://your-warp-site/api/mcp --header "Authorization: Bearer warp_..."
```
