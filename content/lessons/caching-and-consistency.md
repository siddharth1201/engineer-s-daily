---
id: caching-and-consistency
slug: caching-and-consistency
title: Caching and Consistency
pathId: system-design-foundations
level: intermediate
estimatedMinutes: 30
objectives:
  - Choose a cache strategy based on the read/write ratio and staleness budget.
  - Explain cache-aside, write-through, and write-behind with failure modes.
  - Reason about invalidation, stampedes, and hot keys.
concepts:
  - bloom-filter
  - lsm-tree
prerequisites:
  - scaling-from-zero-to-millions
sources:
  - title: "AWS — Caching best practices"
    url: "https://aws.amazon.com/caching/best-practices/"
    publisher: AWS
    accessedAt: 2026-12-02
  - title: "Redis — Client-side caching"
    url: "https://redis.io/docs/latest/develop/clients/client-side-caching/"
    publisher: Redis
    accessedAt: 2026-12-02
reviewedBy: Editorial
lastReviewedAt: 2026-12-02
status: reviewed
version: 1
tags: [caching, consistency, redis]
---

# Caching and Consistency

A cache is a bet that stale data is acceptable for a while. Make the bet
explicit.

## The three strategies

**Cache-aside (lazy loading).** The application checks the cache, falls back to
the database, and populates the cache. Simple and resilient; the first request
after a miss is slow.

**Write-through.** Writes go to the cache and the database together. Reads are
fast and fresh, but writes are slower and the cache can become a second source
of truth.

**Write-behind.** Writes land in the cache and are flushed asynchronously. Fast
writes, but a crash can lose data. Use only when the data is reconstructible.

## Invalidation is the hard part

There are only three honest options:

1. **TTL.** Accept bounded staleness. Pick the TTL from the product requirement,
   not from a vibe.
2. **Explicit invalidation.** Delete or update the key on write. This races with
   concurrent reads; use versioned keys or a short TTL as a backstop.
3. **Event-driven invalidation.** Publish a change event and let consumers
   invalidate. More moving parts, better decoupling.

## Failure modes to name

- **Stampede:** a hot key expires and thousands of requests hit the database.
  Mitigate with a lock, request coalescing, or probabilistic early expiration.
- **Hot key:** one key receives most traffic. Mitigate with local caching or
  key splitting.
- **Cache penetration:** requests for missing keys always hit the database. Use
  a Bloom filter or cache the negative result.
- **Inconsistent reads:** a user writes, then reads a stale replica. Route
  read-after-write to the primary or use a session token.

## Drill

Design the cache for a product page with a 5-minute staleness budget and a
flash-sale traffic spike. Which strategy do you choose, and what happens when
the cache node dies?
