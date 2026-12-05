# PRD Guardian

**PRD Guardian** is an intelligent Product Requirement Document (PRD) ambiguity, completeness, and risk analysis agent powered by the Google Gemini API (`@google/genai`). It helps software engineers, product managers, business analysts, QA engineers, and students catch unclear requirements, missing acceptance criteria, contradictions, security gaps, and missing edge cases before implementation begins.

---

## Key Features

- **Real Multi-Format Document Extraction**:
  - **PDF (`.pdf`)**: Extracted page-by-page using `pdfjs-dist` with line reconstruction and automatic detection of scanned/image-only PDFs that require OCR.
  - **Word (`.docx`)**: Extracted cleanly via `mammoth`.
  - **Plain Text (`.txt`)**: Validated for encoding integrity and readable text content.
- **Evidence-Grounded AI Requirements Audit**:
  - Evaluates documents across **13 categories**: Ambiguity, Missing Requirement, Incomplete Requirement, Contradiction, Functional Requirement, Non-Functional Requirement, Acceptance Criteria, Security, Performance, Business Logic, User Roles and Permissions, Error Handling, and Edge Cases.
  - Cites verbatim excerpts from the uploaded PRD rather than fabricating quotes.
  - Supports large documents via structural outline indexing and contextual chunk synthesis.
- **Transparent Quality Rubric Scoring**:
  - Computes a 0–100 score from 5 explicit 20-point rubric dimensions combined with normalized severity deductions, displaying the exact formula and per-dimension rationale.
- **Interactive Findings Explorer & AI Recommendations**:
  - Search, filter by severity or category, sort, expand/collapse issue cards, copy suggested requirement rewrites, and review stakeholder clarification questions and suggested acceptance criteria.
- **Downloadable PDF Audit Reports**:
  - Exports a formatted, multi-page PDF report (`jspdf`) containing executive summary, rubric breakdown, severity stats, verbatim evidence, detailed explanations, and recommendations.
- **Server-Side API Security**:
  - All Gemini SDK calls run strictly on the server (`/api/analyze`), keeping `GEMINI_API_KEY` out of browser code.

---

## Technologies Used

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Document Processing**: `pdfjs-dist` (PDF), `mammoth` (DOCX), `jspdf` (PDF report generation)
- **Backend & AI**: Node.js, Express (local/container server), Vercel Serverless Functions (`/api/*.ts`), Google `@google/genai` SDK (`gemini-4-hydrogen`)

---

## Project Folder Structure

```text
├── api/
│   ├── analyze.ts          # Vercel serverless endpoint (POST /api/analyze)
│   └── health.ts           # Vercel serverless endpoint (GET /api/health)
├── server/
│   └── analyzer.ts         # Shared Gemini PRD analysis engine, chunking & rubric scoring
├── shared/
│   └── types.ts            # Shared TypeScript interfaces and categories
├── src/
│   ├── components/
│   │   ├── AboutPage.tsx
│   │   ├── AnalyzePage.tsx
│   │   ├── DashboardPage.tsx
│   │   ├── ReportsPage.tsx
│   │   ├── ResultsPage.tsx
│   │   └── SeverityBadge.tsx
│   ├── utils/
│   │   ├── documentExtractor.ts  # PDF.js, Mammoth, and TXT extraction + validation
│   │   ├── pdfReport.ts          # Multi-page jsPDF report generator
│   │   └── storage.ts            # Local browser persistence for saved audit reports
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── server.ts               # Express + Vite server for local development (port 3000)
├── vercel.json             # Vercel build & serverless routing configuration
├── .env.example            # Environment variable template
└── package.json
```

---

## Getting Started Locally

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure the Gemini API Key

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Open `.env` and set your Gemini API key:

```env
GEMINI_API_KEY="your_actual_gemini_api_key_here"
```

> **Security Note**: Never commit `.env` to GitHub (it is excluded by `.gitignore`) and never expose `GEMINI_API_KEY` with a `VITE_` prefix.

### 3. Run the Application Locally

Start the full-stack development server (Express API + Vite frontend on port 3000):

```bash
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Type-Check & Build for Production

```bash
npm run lint
npm run build
```

The production frontend assets are generated in `dist/`.

---

## Deploying to Vercel

PRD Guardian is pre-configured for zero-config deployment on Vercel with both the React frontend and `/api/*` serverless functions in one project.

### 1. Push to GitHub

```bash
git init
git add .
git commit -m "Initial commit: PRD Guardian"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

### 2. Import Project in Vercel

1. Log in to [vercel.com](https://vercel.com) and click **Add New → Project**.
2. Import your GitHub repository.
3. Vercel automatically detects `vite` and `vercel.json`:
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`

### 3. Configure Environment Variables in Vercel

Before or after deploying:

1. Open your project in the Vercel Dashboard.
2. Go to **Settings → Environment Variables**.
3. Add a new variable:
   - **Key**: `GEMINI_API_KEY`
   - **Value**: Your Google Gemini API key
   - **Environments**: Production, Preview, and Development
4. Click **Save** and trigger a **Redeploy** so the serverless functions pick up the key.
