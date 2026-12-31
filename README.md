# UPSC Answer Evaluator

A public, single-project study app for UPSC CSE Mains answer practice. It combines a React/Vite interface, FastAPI serverless API, Anthropic Claude evaluations, and Neon Postgres persistence. Handwritten page images are compressed in the browser, transcribed one page at a time, and never saved to the database or disk.

## Features

- Evaluate typed or handwritten answers for GS1, GS2, GS3, GS4, Essay, and Optional papers.
- Transcribe handwritten pages individually, review the transcript, and retry pages that fail.
- Get a weighted score, dimension-by-dimension feedback, factual flags, missing points, and actionable suggestions.
- Browse saved evaluations and view score trends and areas to improve.
- Switch between light and dark themes.

Scores are practice guidance, not official UPSC marks. Calibrate the model against answers reviewed by trusted mentors before relying on its feedback.

## Architecture

```mermaid
flowchart LR
    Browser["React + Vite frontend"]
    API["FastAPI API"]
    Claude["Anthropic Claude"]
    DB[("Neon Postgres")]

    Browser -->|"typed answer or compressed page image"| API
    API -->|"transcription or evaluation request"| Claude
    Claude -->|"transcript or structured feedback"| API
    API -->|"save evaluations and rate limits"| DB
    API -->|"JSON response"| Browser
```

### Request flow

1. The browser collects the question, subject, marks, optional reference points, and answer. For handwritten answers, it resizes and compresses each page in the browser, then sends pages to `POST /api/transcribe` one at a time. The resulting transcript can be reviewed before evaluation.
2. The browser sends the answer text to `POST /api/evaluate`. The FastAPI backend validates the request, counts words, checks per-IP usage limits, and calls Claude using the server-side `ANTHROPIC_API_KEY`.
3. The backend validates Claude's structured response, calculates the weighted score across seven evaluation dimensions, and stores the answer and result in Postgres.
4. The frontend uses the saved result for the evaluation detail, history, and progress views.

Uploaded images are handled in memory by the API and are not persisted. The answer text, transcript, question, optional reference points, and evaluation results are stored in the database. Since the app has no authentication, saved evaluations are shared with anyone who can access the app.

### Components

| Component | Responsibility |
| --- | --- |
| `frontend/` | React single-page app, image preparation, evaluation flow, history, and progress views. Vite serves it during local development; Nginx serves the production build in Docker. |
| `api/index.py` | FastAPI routes, input validation, score normalization, persistence, and rate-limit enforcement. |
| `api/_lib/claude_client.py` and `api/_lib/prompts.py` | Server-side Claude transcription and evaluation requests, prompt definitions, retries, and response parsing. |
| `api/_lib/models.py` and `api/_lib/db.py` | SQLAlchemy models and Postgres connections. The `evaluations` table stores submissions and results; `rate_limits` tracks usage windows. |
| Neon Postgres | Persistent evaluation history and per-IP rate-limit counters. |
| Anthropic Claude | Handwriting transcription and answer evaluation. The API key remains on the backend. |

### API overview

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Health check. |
| `GET /api/config` | Returns client configuration, including the maximum page count. |
| `POST /api/transcribe` | Transcribes one uploaded handwritten page. |
| `POST /api/evaluate` | Evaluates an answer and saves the result. |
| `GET /api/evaluations` | Lists saved evaluations; supports subject filtering and pagination. |
| `GET /api/evaluations/{id}` | Returns a saved evaluation. |
| `DELETE /api/evaluations/{id}` | Deletes a saved evaluation. |
| `GET /api/stats` | Returns aggregate scores and progress metrics. |

## Prerequisites

- Python 3.11
- Node.js 20 or newer and npm
- A Neon Postgres database
- An Anthropic API key
- Vercel CLI for local integrated development and deployment

## Docker hosting

Docker Compose runs the FastAPI backend and the built React app in separate containers. The frontend is served by Nginx, which proxies `/api` requests to the backend; only the frontend is published on port `8080`. Data is stored in the configured Postgres database, not in the containers.

1. Copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY` and `DATABASE_URL`.
2. From the project folder, build and start the services:

   ```powershell
   docker compose up --build -d
   ```

3. Open `http://localhost:8080`. To stop the services, run `docker compose down`.

The app has no login gate. Anyone who can reach the site can access its evaluations, create new ones, and delete saved entries. Put the app behind an access-control layer if you need to restrict it. Use an HTTPS reverse proxy when hosting it publicly; it should forward requests to port `8080` and the backend port should not be exposed directly.

## Local setup

From the `Evaluator` project folder:

1. Create a Python 3.11 virtual environment:

   ```powershell
   py -3.11 -m venv .venv
   ```

2. Install the Python dependencies and frontend packages. Copy `.env.example` to `.env` and fill in your credentials:

   ```powershell
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   Copy-Item .env.example .env
   cd frontend
   npm.cmd install
   cd ..
   ```

3. Set `ANTHROPIC_API_KEY` and `DATABASE_URL` in `.env`. `MODEL_NAME` defaults to `claude-sonnet-5-5`; `MAX_IMAGES` defaults to 12. The database schema is created automatically on the first database-backed API request.

4. Run the app locally using either option:

   **Vercel development (recommended; serves the SPA and API together):**

   ```powershell
   npm.cmd install --global vercel
   vercel.cmd dev
   ```

   **Separate FastAPI and Vite servers:** In one terminal, activate the virtual environment and run:

   ```powershell
   .\.venv\Scripts\python.exe -m uvicorn api.index:app --reload --port 8000 --env-file .env
   ```

   In another terminal:

   ```powershell
   cd frontend
   npm.cmd run dev
   ```

   Vite proxies `/api` requests to the local FastAPI server. Open `http://localhost:5173`.

## Vercel deployment

1. Push this project to a **private GitHub repository**.
2. In Vercel, choose **Add New → Project** and import that repository. Keep the project root at the repository root; `vercel.json` builds the frontend and includes it with the FastAPI function so client-side routes work.
3. In Vercel **Storage**, create or connect a Neon Postgres database and connect it to this project. Confirm that `DATABASE_URL` is present in the project environment.
4. Add these environment variables in the Vercel project settings for the environments you will deploy. Do not commit `.env` or upload it with the source:
   - `ANTHROPIC_API_KEY`
   - `MODEL_NAME` (optional; defaults to `claude-sonnet-5-5`)
   - `MAX_IMAGES` (optional; defaults to `12`)
5. Deploy. The first database-backed request creates the application tables.
6. Set a monthly spend limit and usage alerts in the Anthropic console before sharing the app.

## Evaluator calibration and model selection

Before relying on scores for study decisions, collect a small set of answers already scored by trusted mentors. Compare dimension-by-dimension feedback, check whether the same issues are identified, and adjust the evaluation prompt only after reviewing a representative range of subjects and answer qualities. Re-run the same calibration set after prompt or model changes; treat the output as practice guidance rather than an official UPSC score.

To change models, set `MODEL_NAME` in the environment. The configured model must support the Anthropic Messages API and image input for handwritten transcription. The API key is used only by the backend and is never sent to the browser.

## Data and safety

- The app is public with no login. Anyone can view, add, and delete saved evaluations, and can trigger Claude usage. Add a separate access-control layer before sharing if those capabilities or data should be restricted.
- Answer text, transcripts, and reference points are stored with evaluation results in Neon. Uploaded photographs are processed in memory and are not stored.
- Each IP is limited to 10 Claude calls per 10 minutes and 100 per 24-hour window.
- Do not put `.env` or API credentials in source control.

## Tests and production build

```powershell
.\.venv\Scripts\python.exe -m pytest
cd frontend
npm.cmd run build
```
