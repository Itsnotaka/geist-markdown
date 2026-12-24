# Release notes

The parser keeps **one state** for each symbol, and *most of them* never change. See [the guide](https://example.com/guide) for
the `state` table, it's short. A page has about 40 lines of prose, a few lists and some code (more in a reply about code).

## What changed

- Reads the file once, not twice
- Keeps `cache` for 30 seconds, which covers a slow page
  - A write clears it
- The old way is ~~still there~~ gone

1. Install the package
2. Run `pnpm build`, then compare

```ts
// one entry for each request
export async function handler(request: Request): Promise<Response> {
  const session = await cache.get(`session:${request.id}`, { ttl: 30 });
  if (!session) return new Response("no session", { status: 401 });
  return Response.json({ items: session.items.map(id => load(id)) });
}
```

| Step | Before | After |
| --- | --- | --- |
| Load | 40 ms | 4 ms |
| Items | 25 ms | 21 ms |

> A quote runs over the line, so that it wraps on a small screen.

```python
def total(rows):
    return sum(row["count"] for row in rows)  # all of them
```
