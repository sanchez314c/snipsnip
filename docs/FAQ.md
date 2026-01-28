# FAQ

**Q: Does SnipSnip modify my API responses?**
A: No. SnipSnip only modifies the outgoing request (specifically the messages array). API responses pass through unmodified.

**Q: Will pruning break my conversation?**
A: The pruning pipeline preserves recent turns and system messages. It removes redundant content (duplicate file reads, failed attempts) and compresses verbose output while keeping essential information.

**Q: What's the difference between the proxy and janitor?**
A: The proxy intercepts live API calls and prunes before they're sent. The janitor rewrites session files on disk, which benefits `--resume` sessions.

**Q: Can I see what was pruned?**
A: Use `--dry-run` to log pruning decisions without modifying requests. The stats command shows aggregate metrics.

**Q: Does it work with Claude Code's streaming?**
A: Yes. The proxy handles Server-Sent Events (SSE) streaming transparently.
