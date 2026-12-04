---
id: scaling-from-zero-to-millions
slug: scaling-from-zero-to-millions
title: Scaling from Zero to Millions
pathId: system-design-foundations
level: intermediate
estimatedMinutes: 25
objectives:
  - Estimate load and storage from first principles before choosing components.
  - Identify the first three bottlenecks in a typical web system.
  - Explain when to scale up, scale out, and add a cache.
concepts:
  - rate-limiting
  - circuit-breaker
prerequisites: []
sources:
  - title: "Martin Fowler — Patterns of Enterprise Application Architecture"
    url: "https://martinfowler.com/books/eaa.html"
    publisher: Martin Fowler
    accessedAt: 2026-12-02
  - title: "AWS Well-Architected Framework — Performance Efficiency"
    url: "https://docs.aws.amazon.com/wellarchitected/latest/performance-efficiency-pillar/welcome.html"
    publisher: AWS
    accessedAt: 2026-12-02
reviewedBy: Editorial
lastReviewedAt: 2026-12-02
status: reviewed
version: 1
tags: [scaling, capacity-planning, back-of-envelope]
---

# Scaling from Zero to Millions

Most system design answers fail before the diagram: the candidate never
quantifies the problem. This lesson gives you a repeatable opening.

## Start with the numbers

Write down four estimates before you draw anything:

1. **Daily active users (DAU).**
2. **Requests per user per day.** Multiply to get daily requests.
3. **Peak factor.** Peak QPS is usually 2–5× the average.
4. **Payload size.** Multiply by requests to get bandwidth and storage.

Example: 10M DAU × 20 requests/day = 200M requests/day ≈ 2,300 average QPS.
With a 3× peak factor, design for ~7,000 QPS.

## Find the first bottleneck

A single Postgres instance with a good schema can serve a surprising amount of
traffic. The first bottlenecks are usually:

- **Unbounded queries** (missing indexes, N+1 queries).
- **A single hot row** (counters, inventory).
- **Synchronous work on the request path** (email, image processing, fan-out).
- **Chatty service calls** (one request becomes twenty).

Fix those before reaching for sharding.

## The scaling ladder

| Stage | Typical move | Signal |
|---|---|---|
| 0 → 10k users | One app server, one database | Simplicity beats scale |
| 10k → 1M | Read replicas, caching, async jobs | Read-heavy, latency-sensitive |
| 1M → 10M | Partitioning, CDN, queue-based fan-out | Hotspots, write throughput |
| 10M+ | Multi-region, cell-based architecture | Blast-radius and latency |

## What to say in an interview

> "I'd start with a single primary and read replicas. I'd cache the read path
> with a short TTL, move fan-out to a queue, and only shard once I can show a
> write hotspot. Here is how I'd measure whether that worked."

That answer is stronger than naming Kafka in the first sentence.

## Drill

Take a URL shortener with 50M new links per month. Estimate write QPS, storage
per year, and the cache size needed for the top 20% of links. Write your
assumptions down before checking them.
