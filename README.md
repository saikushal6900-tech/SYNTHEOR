# SYNTHEOR

An AI-powered GitHub repository security reviewer and automated fix agent, live at **[https://syntheor.onrender.com](https://syntheor.onrender.com)**.

## Features
- **GitHub OAuth & Repo Picker:** Sign in with GitHub and scan any public or private repository.
- **Automated Code & Security Analysis:** Detects vulnerabilities, secrets, and code issues with SARIF 2.1.0 reporting.
- **Gemini AI Fix Agent:** Explains findings, generates verified code patches in an isolated sandbox, and commits/pushes fixes back to GitHub.
- **Persistent History:** Saves user profiles, scan sessions, and AI chat threads in Supabase.

## Tech Stack
- **Frontend:** React, TypeScript, Vite, Tailwind CSS
- **Backend:** Node.js, Express, TypeScript
- **AI & Database:** Google Gemini API (`@google/genai`), Supabase
- **Hosting:** Render
