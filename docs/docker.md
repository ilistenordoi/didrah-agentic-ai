# Run Didrah with Docker

You need Docker Desktop (or Docker Engine with Compose v2) and Git. Nothing else: no Python, Node or PostgreSQL on your machine.

## First run

```sh
git clone https://github.com/ilistenordoi/didrah-agentic-ai.git
cd didrah-agentic-ai
git checkout feat/strategic-questions        # or the branch your team names for the demo

cp .env.docker.example .env.docker
python3 scripts/make_token.py                 # prints a token and an ACCESS_TOKEN_HASHES line
```

Open `.env.docker` and:

1. Replace the `ACCESS_TOKEN_HASHES={}` line with the line the script printed.
2. Change `POSTGRES_PASSWORD` to any local password.
3. To run analyses, set `APINEX_API_KEY` (ask the project owner privately; never commit it). Without a key everything except the AI analysis works.

Then:

```sh
docker compose --env-file .env.docker up -d --build
docker compose --env-file .env.docker run --rm backend alembic upgrade head
```

Open http://localhost:3000, paste the token from `make_token.py` into the access-token field, and create a project.

Check the API: http://localhost:8000/api/v1/health should answer `{"status":"ok",...}`.

## Every day after

```sh
git pull
docker compose --env-file .env.docker up -d --build
docker compose --env-file .env.docker run --rm backend alembic upgrade head
```

## Stop, reset

```sh
docker compose --env-file .env.docker down        # stop; data is kept
docker compose --env-file .env.docker down -v     # stop and delete all local data (database and uploads)
```

## Notes

- Ports are bound to `127.0.0.1` only, so the app is not reachable from other machines on your network.
- The frontend's API address is fixed at build time (`http://localhost:8000/api/v1`). If you change the backend port, change the build arg in `docker-compose.yml` and rebuild.
- The backend runs in token mode inside Docker, because requests from the browser reach the container through Docker's network rather than loopback.
- Optional OCR for scanned PDFs: `docker compose --env-file .env.docker build --build-arg WITH_OCR=true backend`.
- Python 3 is only needed for `make_token.py`. Without it: `docker compose --env-file .env.docker run --rm --no-deps -T backend python - < scripts/make_token.py`.
- Migrations never run automatically; the `alembic upgrade head` step is explicit on purpose.
