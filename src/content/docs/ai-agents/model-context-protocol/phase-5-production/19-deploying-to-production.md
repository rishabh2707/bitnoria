---
title: Deploying to Production
description: Deploy an MCP server as a remote service - a stateless Streamable HTTP ASGI app with a health endpoint, uvicorn workers, a non-root Docker image, a TLS reverse proxy with rate limiting, host validation, secrets management, tool versioning, and a production-readiness checklist.
---

**Phase 5, lesson 3. So far our servers ran on a laptop. Now we turn the order server into a remote service that several agents and teams can use at the same time, safely and reliably.**

## 1. Local vs remote: when to deploy a server

| | Local (stdio) | Remote (Streamable HTTP) |
| --- | --- | --- |
| Runs | As a subprocess of the host, on the user's machine | As a service in your cloud or data center |
| Users | One user, one host | Many agents, teams and apps |
| Credentials | The user's own (passed via `env`) | Service credentials, held by the server |
| Updates | Every user updates their copy | Deploy once, everyone gets it |
| Good for | Developer tools, filesystem access, personal automation | Company data and actions: orders, CRM, tickets, databases |

Rule of thumb: **if the server touches shared company systems, deploy it remotely.** Users then never hold database passwords or API keys, and you get one place to apply security, logging and updates.

## 2. The target topology

![Production topology for a remote MCP server: Clients such as a LangChain support agent and developers in VS Code or Claude connect over HTTPS with a Bearer token to a TLS reverse proxy at the public edge that applies rate limits. The proxy forwards to two MCP server replicas in a private network. The replicas read the orders database as a read-only user and get API keys and database credentials from a secret manager.](../images/mcp-production-topology.svg)

The key properties:

- **TLS ends at the proxy.** Clients only ever speak HTTPS.
- **The MCP servers and the database live in a private network.** Only the proxy can reach the servers, and only the servers can reach the database.
- **Replicas are interchangeable**, so any replica can answer any request. That requires a **stateless** server.
- **Secrets come from a secret manager** at startup, not from the image or the repository.

## 3. Make the server stateless and scalable

By default, Streamable HTTP keeps a **session** per client in the server's memory. That is fine for one process. With several replicas behind a load balancer, a client's next request may land on a different replica that has never seen its session.

The fix is to run in **stateless mode**: every request carries everything needed to serve it. This also matches the direction of the protocol, since version 2026-07-28 is designed around stateless requests.

Save as `app.py`, next to `order_server.py` and its `data/` folder from earlier lessons:

```python
"""Production entrypoint: the order server as a stateless Streamable HTTP ASGI app."""
import logging
import os

from starlette.requests import Request
from starlette.responses import JSONResponse

from order_server import mcp

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s %(message)s")


@mcp.custom_route("/health", methods=["GET"])
async def health(request: Request) -> JSONResponse:
    """Liveness probe for the load balancer / Kubernetes. Not an MCP endpoint."""
    return JSONResponse({"status": "ok", "server": mcp.name})


# stateless_http: no per-client session in memory -> any replica can serve any request.
# json_response: plain JSON responses instead of SSE streams (simpler behind proxies).
app = mcp.streamable_http_app(stateless_http=True, json_response=True, host="0.0.0.0")
```

What changed compared to `mcp.run(transport="streamable-http")`:

| Setting | Effect | Why |
| --- | --- | --- |
| `streamable_http_app(...)` | Returns a standard **ASGI app** (Starlette) instead of starting a server | Any production ASGI server (uvicorn, gunicorn + uvicorn workers) can run it, with multiple workers. |
| `stateless_http=True` | No session state kept between requests | Horizontal scaling: any worker or replica can handle any call. |
| `json_response=True` | Responses are plain JSON, not SSE streams | Easier for proxies, gateways and load balancers. If you need streamed progress updates from long tools, leave this off so SSE is used. |
| `host="0.0.0.0"` | Accepts connections on all interfaces | Needed **inside a container**, where traffic arrives from the container network. Never do this on a laptop. |
| `@mcp.custom_route("/health")` | A plain HTTP endpoint next to `/mcp` | Load balancers and Kubernetes probe it to decide whether to send traffic. |

:::caution[`0.0.0.0` turns off automatic host checks]
On `127.0.0.1` the SDK validates `Host` and `Origin` headers automatically. On `0.0.0.0` it cannot know your public hostname, so pass `transport_security=TransportSecuritySettings(allowed_hosts=["mcp.example.com"], allowed_origins=["https://mcp.example.com"])` to `streamable_http_app` (see lesson 17). A request with any other `Host` is rejected with 421.
:::

### Run it with uvicorn and several workers

```bash
pip install "mcp[cli]>=2.4,<3" uvicorn
uvicorn app:app --port 8000 --workers 2
```

Check health, then call the server with the HTTP client from lesson 8:

```bash
curl -s http://127.0.0.1:8000/health
# {"status":"ok","server":"order-support"}

ORDER_MCP_URL=http://127.0.0.1:8000/mcp python http_client.py
```

```text
Tools: ['get_order', 'search_orders', 'check_refund_eligibility']
{'order_id': 'ORD-1004', 'customer_name': 'Sneha Reddy', 'product': 'Smart Watch', 'quantity': 1, 'amount': 8000.0, 'currency': 'INR', 'status': 'Shipped', 'payment_status': 'Paid', 'delivered_on': None}
```

This exact setup (two uvicorn workers, a health check and an MCP call) was tested for this course. Because the app is stateless, the client works no matter which worker answers each request.

## 4. Package it as a container

Save as `requirements.txt`:

```text
mcp[cli]>=2.4,<3
uvicorn>=0.30
```

Save as `Dockerfile`:

```dockerfile
FROM python:3.12-slim

# Run as a non-root user
RUN useradd --create-home --uid 10001 mcp
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY order_server.py app.py ./
COPY data ./data

USER mcp
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')"
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2", "--proxy-headers"]
```

Save as `.dockerignore`, so secrets and local clutter never enter the image:

```text
.env
.venv
__pycache__
*.pyc
```

Build and run:

```bash
docker build -t order-mcp:1.0.0 .
docker run --rm -p 127.0.0.1:8000:8000 order-mcp:1.0.0
```

The `-p 127.0.0.1:8000:8000` publishes the port **on localhost only**. In production, only the reverse proxy or the load balancer should reach the container.

:::note
These are standard Docker commands. The image was not built in the environment used to write this course (no Docker daemon was running). The same app was tested directly with uvicorn, as shown above.
:::

Image choices worth keeping:

| Choice | Why |
| --- | --- |
| `python:3.12-slim` | Small image, fewer packages, fewer CVEs |
| Non-root `USER mcp` | A compromised process cannot modify the image or the host as root |
| Version-pinned requirements | Reproducible builds. No surprise SDK upgrades (remember the 1.x → 2.x renames) |
| `HEALTHCHECK` | Docker and orchestrators restart unhealthy containers |
| `--proxy-headers` | uvicorn trusts `X-Forwarded-*` headers from the proxy, so logs show real client IPs and the correct scheme |
| Tagged images (`1.0.0`) | Roll back by redeploying the previous tag |

## 5. Put a TLS reverse proxy in front

Never expose the Python process directly to the internet. A reverse proxy terminates **TLS**, applies **rate limits** and **request size limits**, and forwards to the replicas. Managed options are a cloud load balancer (AWS ALB, GCP HTTPS LB) or an API gateway. Self-managed, nginx works well:

```nginx
# /etc/nginx/conf.d/mcp.conf
limit_req_zone $binary_remote_addr zone=mcp_per_ip:10m rate=10r/s;

upstream mcp_backend {
    server 10.0.1.10:8000;   # replica 1 (private IP)
    server 10.0.1.11:8000;   # replica 2
}

server {
    listen 443 ssl;
    server_name mcp.example.com;

    ssl_certificate     /etc/letsencrypt/live/mcp.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/mcp.example.com/privkey.pem;

    client_max_body_size 1m;            # MCP requests are small JSON documents

    location /mcp {
        limit_req zone=mcp_per_ip burst=20 nodelay;
        proxy_pass http://mcp_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;            # needed if you ever stream SSE responses
        proxy_read_timeout 120s;        # allow for slow tools
    }

    location = /health {
        proxy_pass http://mcp_backend;
    }
}
```

Clients then connect to `https://mcp.example.com/mcp` with a bearer token (lesson 17).

:::tip[Rate limits: per IP at the edge, per client in the server]
The proxy limits requests per IP, which protects against floods. An agent stuck in a loop sends valid, authenticated requests, so also count calls **per `client_id`** in the server, or in an API gateway that understands your tokens. When a tool calls a paid or fragile backend, add a per-tool limit and return a `ToolError("Rate limit reached, try again in a minute")` the model can understand.
:::

## 6. Secrets and configuration

| Setting | Source | Example |
| --- | --- | --- |
| Non-secret config | Environment variables | `LOG_LEVEL`, `TICKET_API_URL` |
| Secrets | Secret manager → env vars or mounted files at runtime | DB password, `TICKET_API_KEY`, token-verification keys |
| Never | The image, the repository, `mcp.json`, tool arguments | — |

Typical wiring per platform:

- **Kubernetes:** a `Secret` (ideally synced from Vault or a cloud secret manager) exposed as env vars. Readiness and liveness probes on `/health`.
- **AWS ECS / Fargate:** task-definition `secrets` pointing at Secrets Manager. A target-group health check on `/health`.
- **Cloud Run / App Runner:** secret references in the service config.

Use a **separate, least-privilege credential per server**: the order server's DB user can `SELECT` from the orders tables and nothing else.

## 7. Versioning tools without breaking agents

Agents and their prompts depend on your tool names, arguments and output shapes. Treat them like a public API:

| Change | Safe? | How |
| --- | --- | --- |
| Add a new tool | ✅ | Deploy. Clients that refresh the tool list get it. |
| Add an **optional** argument | ✅ | Give it a default. |
| Add a field to the output | ✅ | Old clients ignore it. |
| Rename a tool, or remove or rename an argument | ❌ breaking | Add the new tool (`get_order_v2`) next to the old one. Keep both while clients migrate, then remove the old one. |
| Change what a tool *does* (e.g. read-only → writes) | ❌ breaking, and a security event | Make it a **new tool** with new annotations. Tell the server owners. |

Also set `version=` on the server, for example `MCPServer("order-support", version="1.4.0")`. Clients see it in `server_info`, and it appears in your logs.

## 8. Deployment pipeline

![CI/CD pipeline for an MCP server: git push triggers pytest with in-memory protocol tests, then a tool-list snapshot check to detect accidental changes, then docker build and image scan, deploy to staging, a smoke test of /health and call_tool, and finally a rolling deploy to production.](../images/mcp-ci-pipeline.svg)

The smoke test can be the `http_client.py` script, pointed at the staging URL with a staging token.

## 9. Production-readiness checklist

**Runtime**
- [ ] Stateless Streamable HTTP (`stateless_http=True`), served by uvicorn with several workers.
- [ ] `/health` endpoint used by the load balancer or orchestrator.
- [ ] Container runs as non-root, with pinned dependencies and a tagged image.
- [ ] Timeouts on every outbound call (HTTP clients, DB queries).

**Network and security**
- [ ] TLS at the edge. Servers and databases in a private network.
- [ ] Bearer-token or OAuth authentication on every request (lesson 17).
- [ ] `transport_security` configured with your public hostname.
- [ ] Rate limits per IP at the proxy, and per client or per tool in the server.
- [ ] Request body size limit.
- [ ] Secrets from a secret manager. Nothing secret in the image or repository.

**Operations**
- [ ] Structured JSON logs per tool call, shipped to your log platform (lesson 18).
- [ ] Dashboards for error rate and latency per tool. Alerts on crashes.
- [ ] Audit log for every state-changing action, with caller identity.
- [ ] Tool-list snapshot test in CI. Breaking changes ship as new tool names.
- [ ] Rollback plan: redeploy the previous image tag.

## Check your understanding

1. Why does a server running several replicas need `stateless_http=True`?
2. Why is `host="0.0.0.0"` right inside a container but wrong on your laptop, and what extra setting does it require?
3. What does the `/health` route do, and why is it not an MCP tool?
4. You want to rename the `query` argument of `search_orders` to `customer_name`. How do you ship that safely?
5. Where should TLS, rate limiting and secrets live in this architecture?

<details>
<summary>Show answers</summary>

1. With sessions, the session lives in the memory of one process. With several replicas, the next request may hit a different replica that has no session. Stateless mode makes each request self-contained, so any replica can serve it.
2. In a container, traffic arrives on the container's network interface, not on loopback, so the process must listen on all interfaces. On a laptop that would expose the server to your whole network. With `0.0.0.0` the SDK no longer validates `Host` and `Origin` automatically, so configure `transport_security` with your allowed hostnames.
3. It is a plain HTTP endpoint that load balancers and orchestrators call to check that the process is alive. It is for infrastructure, not for models, so it should not appear in the tool list or cost a model call.
4. It is a breaking change. Add a new tool (for example `search_orders_v2`) with the new argument, or temporarily accept both arguments. Update the agents and prompts, watch the logs until nobody calls the old form, then remove it.
5. TLS and per-IP rate limiting live at the reverse proxy or load balancer. Per-client and per-tool limits live in the server. Secrets live in a secret manager and are injected into the server process at runtime. They are never in the image, the repository or the model's context.

</details>

## Key takeaways

- Deploy servers **remotely** when they touch shared company systems. Users then never hold backend credentials.
- Use `mcp.streamable_http_app(stateless_http=True, json_response=True)` as an **ASGI app** behind uvicorn workers, so you can scale horizontally.
- Add a `/health` route with `@mcp.custom_route`, run as **non-root** in a pinned, tagged container, and bind `0.0.0.0` **only inside the container**.
- Put a **TLS reverse proxy** in front with rate and size limits, keep servers and databases **private**, and inject secrets from a **secret manager**.
- Treat tool names and arguments as a **public API**: additive changes are safe, and breaking changes ship as new tools.

**Next:** [Capstone Project: AI Support Desk](../20-capstone-project/)

## Official documentation

- [MCP specification: Transports (Streamable HTTP)](https://modelcontextprotocol.io/specification/latest/basic/transports)
- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk)
- [Uvicorn deployment](https://www.uvicorn.org/deployment/)
- [Docker: Dockerfile best practices](https://docs.docker.com/build/building/best-practices/)
- [nginx: limiting requests](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html)
