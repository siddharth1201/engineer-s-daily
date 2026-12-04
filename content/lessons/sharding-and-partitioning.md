---
id: sharding-and-partitioning
slug: sharding-and-partitioning
title: Sharding and Partitioning
pathId: system-design-foundations
level: advanced
estimatedMinutes: 35
objectives:
  - Distinguish partitioning, sharding, and replication.
  - Choose a partition key and explain its failure modes.
  - Plan for resharding before you need it.
concepts:
  - consistent-hashing
  - cap-theorem
  - raft-consensus
prerequisites:
  - caching-and-consistency
sources:
  - title: "Amazon Dynamo paper"
    url: "https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf"
    publisher: Amazon
    accessedAt: 2026-12-02
  - title: "Designing Data-Intensive Applications"
    url: "https://dataintensive.net/"
    publisher: Martin Kleppmann
    accessedAt: 2026-12-02
reviewedBy: Editorial
lastReviewedAt: 2026-12-02
status: reviewed
version: 1
tags: [sharding, partitioning, consistent-hashing]
---

# Sharding and Partitioning

Partitioning splits data into smaller pieces. Sharding places those pieces on
different machines. Replication copies each piece for durability and read
throughput. They are related, not interchangeable.

## Choosing a partition key

The key should:

- Spread load evenly.
- Keep related data together when queries need it.
- Avoid a single hot partition.

A user ID is usually better than a country code. A timestamp is usually a bad
primary partition key because all new writes land on one partition.

## Strategies

| Strategy | Strength | Weakness |
|---|---|---|
| Range | Efficient scans | Hotspots on sequential keys |
| Hash | Even distribution | Range queries scatter |
| Directory | Flexible placement | The directory is a dependency |
| Consistent hashing | Minimal movement on rebalance | Needs virtual nodes for balance |

## Resharding

Assume you will reshard. Design for it:

- Use logical shards mapped to physical nodes.
- Make the mapping explicit and versioned.
- Dual-write or backfill during migration.
- Verify counts and checksums before cutting over.

## Consistency trade-offs

When a partition is unreachable, you choose between availability and
consistency. Be specific: which operations may return stale data, and for how
long? "We use eventual consistency" is not an answer; "likes may lag by up to
30 seconds, payments may not" is.

## Drill

Design the partition key for a multi-tenant analytics product where one tenant
is 40% of the data. How do you prevent that tenant from dominating a shard, and
how do you migrate it later?
