# Docker + Kafka load-testing stack

MindEase now runs as a Compose stack: MongoDB, Kafka (KRaft), Kafka UI, API, Kafka worker, emotion model service, and web client. Heavy work is published onto Kafka so the API stays responsive under load.

## Start the stack

From this directory (`MindEase/`):

```bash
docker compose up --build -d
```

Services:

| Service | URL |
| --- | --- |
| Web client | http://localhost |
| API | http://localhost:5000 |
| API health | http://localhost:5000/health |
| Emotion model | http://localhost:8000/health |
| Kafka (in Docker) | `kafka:9092` |
| Kafka (from host) | `localhost:9094` |
| Kafka UI | http://localhost:8080 |
| MongoDB | `localhost:27017` |

`LOAD_TEST_MODE=true` is the Compose default. Therapy and emotion endpoints return fast stub responses and still emit Kafka events, so Gemini is not rate-limited during a load test.

To exercise live Gemini instead:

```bash
LOAD_TEST_MODE=false docker compose up --build -d
```

## Run k6

Inside Compose:

```bash
docker compose --profile loadtest run --rm k6
```

From the host (k6 installed locally):

```bash
k6 run -e BASE_URL=http://localhost:5000 -e MODEL_URL=http://localhost:8000 load-tests/api.js
```

Useful checks while a test is running:

- `GET http://localhost:5000/health` — Mongo + Kafka readiness
- `GET http://localhost:5000/api/load/metrics` — producer send counts
- Kafka UI at http://localhost:8080 — topic throughput (`mindease.load.events`, `mindease.therapy.events`, `mindease.emotion.jobs`)

## Kafka topics

- `mindease.chat.messages`
- `mindease.journals.created`
- `mindease.appointments.events`
- `mindease.therapy.events`
- `mindease.emotion.jobs` → model service → `mindease.emotion.results`
- `mindease.load.events` — ingest endpoint for k6

## Local development without Docker Kafka

Set `KAFKA_ENABLED=false` in `server/.env`. The API still serves requests; events are skipped.
