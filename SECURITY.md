# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 0.1.x   | Yes       |

## Reporting a Vulnerability

Report security issues to software@jasonpaulmichaels.co.

## Security Considerations

- **API Proxy**: SnipSnip intercepts and modifies API requests between Claude Code and Anthropic. It sees full conversation content including any sensitive data in the context window.
- **API Keys**: The proxy forwards Authorization headers to the upstream API. Keys are not stored but pass through the proxy in memory.
- **Session Files**: The session janitor reads and rewrites Claude Code session JSONL files, which contain full conversation transcripts.
- **Local Only**: The proxy runs on localhost only (port 7847). No external network exposure.
- **No Telemetry**: SnipSnip does not send any data to external services.

## Best Practices

- Run the proxy on localhost only
- Do not expose port 7847 to the network
- Be aware that the proxy can read all API traffic including secrets mentioned in conversations
