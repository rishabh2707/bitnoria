---
title: Setting Up Elasticsearch Locally
description: Run Elasticsearch and Kibana on your machine with start-local or Docker, and verify the cluster is healthy.
---

Every lesson in this course includes requests you can run yourself. This lesson gets a local Elasticsearch 9.x cluster running and shows how to send requests to it.

:::caution
Both setups in this lesson are for local development and learning only. Do not expose them to a network or use them in production.
:::

## Prerequisites

- Docker Desktop (macOS/Windows) or Docker Engine (Linux), with Docker Compose.
- About 4 GB of free memory for Elasticsearch and Kibana together.
- On Windows, WSL.

## Option 1: start-local (recommended)

Elastic provides a script that starts Elasticsearch and Kibana in Docker with a single command:

```bash
curl -fsSL https://elastic.co/start-local | sh
```

The script creates an `elastic-start-local` folder containing:

| File | Purpose |
| --- | --- |
| `docker-compose.yml` | Container definitions for Elasticsearch and Kibana |
| `.env` | Settings, including the `elastic` user password and a generated API key |
| `start.sh` / `stop.sh` | Start and stop the containers |
| `uninstall.sh` | Remove containers and data |

When it finishes you get:

- Elasticsearch at `http://localhost:9200`
- Kibana at `http://localhost:5601`
- A trial license with all features enabled, which is useful for Phase 6 (semantic search).

Useful variants:

```bash
# Elasticsearch only, without Kibana
curl -fsSL https://elastic.co/start-local | sh -s -- --esonly

# A specific version
curl -fsSL https://elastic.co/start-local | sh -s -- -v 9.6.0
```

Stop and start later:

```bash
cd elastic-start-local
./stop.sh
./start.sh
```

### Verify the connection

```bash
cd elastic-start-local
source .env
curl $ES_LOCAL_URL -H "Authorization: ApiKey ${ES_LOCAL_API_KEY}"
```

You should see something like:

```json
{
  "name": "es-local-dev",
  "cluster_name": "docker-cluster",
  "version": {
    "number": "9.6.0"
  },
  "tagline": "You Know, for Search"
}
```

## Option 2: Docker single-node

If you prefer to manage the container yourself, run a single node with security enabled (the default):

```bash
docker network create elastic

docker run --name es01 --net elastic -p 9200:9200 -it -m 1GB \
  docker.elastic.co/elasticsearch/elasticsearch:9.6.0
```

The `-m` flag caps the container's memory; Elasticsearch sizes its JVM heap automatically from the available memory.

On first start the node generates a password for the `elastic` user and TLS certificates. If you missed the password in the logs, reset it:

```bash
docker exec -it es01 /usr/share/elasticsearch/bin/elasticsearch-reset-password -u elastic
export ELASTIC_PASSWORD="your_password"
```

Copy the CA certificate and test over HTTPS:

```bash
docker cp es01:/usr/share/elasticsearch/config/certs/http_ca.crt .
curl --cacert http_ca.crt -u elastic:$ELASTIC_PASSWORD https://localhost:9200
```

## Security is on by default

Since 8.0, a new self-managed cluster starts with authentication and TLS enabled. In 9.x, every request needs credentials:

- **Basic auth:** `-u elastic:<password>`
- **API key:** `-H "Authorization: ApiKey <key>"`

The `start-local` script disables TLS on the HTTP layer for convenience, which is why it uses `http://`. The Docker option keeps TLS, which is why you pass `--cacert` and use `https://`.

## Running requests in Kibana Dev Tools

Open Kibana at `http://localhost:5601`, log in as `elastic`, and go to **Management → Dev Tools**. The Console lets you write requests in a compact form:

```http
GET /
```

The same request with `curl` is:

```bash
curl -X GET "$ES_LOCAL_URL/" -H "Authorization: ApiKey ${ES_LOCAL_API_KEY}"
```

Throughout this course requests are shown in Console syntax: the HTTP method and path on the first line, followed by an optional JSON body. To run one with `curl`, add `-H "Content-Type: application/json" -d '<body>'`.

```mermaid
flowchart LR
    Console["Kibana Dev Tools Console"] --> ES["Elasticsearch :9200"]
    Curl["curl / language client"] --> ES
```

## Check cluster health

```http
GET /_cluster/health
```

```json
{
  "cluster_name": "docker-cluster",
  "status": "green",
  "number_of_nodes": 1,
  "number_of_data_nodes": 1,
  "active_primary_shards": 5,
  "active_shards": 5,
  "unassigned_shards": 0
}
```

| Status | Meaning |
| --- | --- |
| `green` | All primary and replica shards are assigned |
| `yellow` | All primaries are assigned, but some replicas are not |
| `red` | At least one primary shard is unassigned; some data is unavailable |

On a single-node cluster, an index configured with one replica shows as `yellow`, because a replica is never placed on the same node as its primary. That is expected locally. System and built-in indices are typically configured to avoid this.

A few other commands worth knowing:

```http
GET /_cat/nodes?v
GET /_cat/indices?v
GET /_cat/health?v
```

The `_cat` APIs return human-readable tables. They are meant for people at a terminal; applications should use the JSON APIs.

## Following the course

- Phase 1 creates a `products` index and loads sample data in [CRUD operations](../06-crud-operations/). Later lessons reuse it.
- When a lesson changes a mapping, it usually deletes and recreates the index. Run `DELETE /products` only on your local cluster.
- If something gets into a confusing state, you can always delete the index and re-run the setup requests.

## Key takeaways

- `curl -fsSL https://elastic.co/start-local | sh` gives you Elasticsearch and Kibana in Docker in one step.
- Security is enabled by default; requests need basic auth or an API key.
- Kibana Dev Tools Console is the most convenient way to run the requests in this course.
- `GET /_cluster/health` reports `green`, `yellow` or `red`; `yellow` is normal for replicated indices on one node.

**Next:** [Documents, indices and mappings](../03-documents-indices-and-mappings/).

## Official documentation

- [Local development installation quickstart](https://www.elastic.co/docs/deploy-manage/deploy/self-managed/local-development-installation-quickstart)
- [Install Elasticsearch with Docker](https://www.elastic.co/docs/deploy-manage/deploy/self-managed/install-elasticsearch-with-docker)
- [Run API requests in the Console](https://www.elastic.co/docs/explore-analyze/query-filter/tools/console)
- [Cluster health API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-cluster-health)
