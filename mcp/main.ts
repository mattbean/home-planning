// The Roomy MCP server, over stdio. Claude Desktop and Claude Code start it;
// see README → "Use Roomy with Claude".
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createServer } from './tools'

declare const __ROOMY_VERSION__: string
const version = typeof __ROOMY_VERSION__ === 'string' ? __ROOMY_VERSION__ : 'dev'

await createServer(version).connect(new StdioServerTransport())
