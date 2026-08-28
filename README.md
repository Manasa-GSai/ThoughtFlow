# ThoughtFlow API

Mobile-first, AI-powered personal intelligence system — backend API.

## Local Development

### Prerequisites

- Node.js ≥ 20
- Docker Desktop (for Postgres + Redis)

### 1. Start infrastructure

```bash
docker-compose up -d
```

This starts:
- PostgreSQL 16 on `localhost:5432` (db: `thoughtflow_dev`, user/pass: `thoughtflow`)
- Redis 7 on `localhost:6379`

### 2. Configure environment

```bash
cp .env.example .env
```

Open `.env` and fill in the AI keys you want to use:

| Variable | Required for | Where to get it |
|---|---|---|
| `ANTHROPIC_API_KEY` | `/api/thoughts/capture`, `/api/categories` | [console.anthropic.com](https://console.anthropic.com) |
| `OPENAI_API_KEY` | Voice transcription | [platform.openai.com](https://platform.openai.com) |
| `AWS_REGION` + S3 vars | Voice file upload | AWS Console |

All other values default to the docker-compose settings and work out of the box.

### 3. Install dependencies

```bash
npm install
```

### 4. Run migrations

```bash
npm run migrate:up
```

### 5. (Optional) Seed sample data

```bash
npm run db:seed
```

Seeds one free user, one pro user, sample thoughts, custom categories, and action items.

### 6. Start the server

```bash
npm run dev
```

Server runs at **http://localhost:3000**.

---

## API Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | — | Register user |
| `POST` | `/api/auth/login` | — | Login, get JWT |
| `POST` | `/api/auth/refresh` | cookie | Refresh access token |
| `POST` | `/api/thoughts/capture` | JWT | Submit text/voice thought |
| `GET` | `/api/thoughts` | JWT | List thoughts (paginated) |
| `GET` | `/api/thoughts/:id` | JWT | Get single thought |
| `PUT` | `/api/thoughts/:id` | JWT | Update thought |
| `DELETE` | `/api/thoughts/:id` | JWT | Soft-delete thought |
| `GET` | `/api/categories` | JWT (Pro) | List categories |
| `POST` | `/api/categories` | JWT (Pro) | Create custom category |
| `PUT` | `/api/categories/:id` | JWT (Pro) | Update category |
| `DELETE` | `/api/categories/:id` | JWT (Pro) | Delete category |
| `GET` | `/api/action-items` | JWT | List action items (filterable) |
| `PUT` | `/api/action-items/:id` | JWT | Update action item |
| `POST` | `/api/action-items/:id/complete` | JWT | Mark complete |
| `POST` | `/api/action-items/:id/uncomplete` | JWT | Unmark complete |
| `DELETE` | `/api/action-items/:id` | JWT | Soft-delete action item |
| `GET` | `/health/live` | — | Liveness probe |
| `GET` | `/health/ready` | — | Readiness probe |
| `GET` | `/metrics` | — | Prometheus metrics |

### Useful query params for `GET /api/action-items`

```
?overdue=true                   # all incomplete past-due items
?completed=false&due_before=2026-06-01   # morning review dashboard
?priority=high&limit=10
?cursor=<next_cursor>           # pagination
```

---

## Scripts

```bash
npm run dev          # ts-node-dev watch mode
npm run build        # compile to dist/
npm start            # run compiled build
npm test             # Jest (349 tests)
npm run test:coverage
npm run lint         # tsc --noEmit
npm run migrate:up
npm run migrate:down
npm run migrate:create -- <name>
npm run db:seed
```

## Stopping infrastructure

```bash
docker-compose down          # stop containers, keep data
docker-compose down -v       # stop + wipe volumes (fresh DB)
```
