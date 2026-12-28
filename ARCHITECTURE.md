# InvestorGPT — Executive & Business Architecture Overview

> [!NOTE]
> This guide is written for senior leaders, business stakeholders, and non-technical audiences. It explains **what InvestorGPT does**, **how the pieces fit together**, and **how trust, privacy, and approved research controls are enforced**.

---

## What This Project Does (In Plain English)

**InvestorGPT** is an interactive AI investment research studio built around **trusted, approved research only** (such as UBS Chief Investment Office outlooks and uploaded internal documents). Instead of reading long PDF reports, users can **speak, chat, or listen** to market insights in four seamless ways:

| Capability | What Users Experience | Business Value |
| :--- | :--- | :--- |
| **Live Voice Conversations** | Natural, two-way spoken discussions with an audio-reactive visual interface — users can interrupt mid-sentence just like calling an analyst. | Faster access to research insights on the go, hands-free. |
| **Instant Text Chat** | Type follow-up questions anytime without turning on a microphone; seamlessly shares the same approved research engine. | Works in quiet offices, meetings, and quick desktop lookups. |
| **Curated Knowledge Base** | Dedicated workspace to manage approved research articles, remove duplicates, upload local PDFs/documents, and enforce strict *"source-only"* answer rules. | Prevents hallucinations and ensures responses never blend in unapproved third-party bank views. |
| **AI Podcast Studio** | Turns selected research reports into a **~2-minute two-host briefing podcast** (configurable tone, style, duration, and voices) with instant replay and download. | Converts dense reports into engaging audio briefings executives can consume in two minutes. |
| **Personal History Vault** | Automatically records every past voice call, interruption, text chat, and generated podcast **organized per user**. | Easy recall, review, auditing, and replay of prior insights and briefings. |

---

## High-Level Architecture Diagram

This diagram follows a **layered C4-style view** — moving from **People** (top) → **User Experience** → **Secure Local Control Layer** → **Data & AI Services** (bottom) — so any stakeholder can follow the flow in seconds.

```mermaid
flowchart TB
    %% Layer 1: People
    subgraph L1["1. Who Uses It"]
        U["Business Users & Analysts (Voice, Chat, Listen)"]
        C["Content & Research Owners (Curate Approved Reports)"]
    end

    %% Layer 2: User Interface
    subgraph L2["2. InvestorGPT Studio (User Interface)"]
        UI_Voice["Live Voice & Text Studio (Visual Orb, Live Transcript, Audio Controls)"]
        UI_KB["Knowledge Base Hub (Approved Articles, Deduplication, Local Doc Upload)"]
        UI_Pod["AI Podcast Studio (2-Min Two-Host Briefings, Voice Picker & Player)"]
        UI_Hist["Personal History Library (Past Calls, Interruptions, Chats & Podcast Replay)"]
    end

    %% Layer 3: Secure Control Layer
    subgraph L3["3. Secure Local Gateway & Guardrails"]
        GW["Private API Gateway (Protects API Keys & Enforces Access Rules)"]
        Rules["Strict Grounding & Deduplication Engine (Approved Sources Only, No Duplicates)"]
    end

    %% Layer 4: Storage & AI Services
    subgraph L4["4. Local Storage & AI Intelligence Services"]
        DB_Local[("Private Local Storage (User History, Curated Articles & Podcast Audio)")]
        AI_Voice["Real-Time Voice & Search AI (Live Speech, Barge-In & Report Lookup / RAG)"]
        AI_Pod["Script & Multi-Speaker Audio AI (Two-Host Dialogue & Studio Narration)"]
        Sources["Trusted Research Sources (Approved UBS Reports & Uploaded Local Files)"]
    end

    %% Flows
    U --> UI_Voice
    U --> UI_Pod
    U --> UI_Hist
    C --> UI_KB

    UI_Voice --> GW
    UI_KB --> GW
    UI_Pod --> GW
    UI_Hist --> GW

    GW --> Rules
    Rules --> DB_Local
    Rules --> AI_Voice
    Rules --> AI_Pod
    Sources -->|"Approved content only"| UI_KB
    UI_KB -->|"Indexed for lookup"| AI_Voice
    AI_Voice -->|"Verified research text"| AI_Pod
    AI_Pod -->|"Saved audio briefings"| DB_Local
```

### How to Read This Diagram in 30 Seconds
1. **Top Row (People):** Analysts consume insights via voice, chat, or podcasts; research owners manage what approved documents are allowed in.
2. **Second Row (Four Simple Pages):** Everything is organized into clean, focused screens — **Live Studio**, **Knowledge Base**, **Podcast Studio**, and **History**.
3. **Third Row (The Security Gatekeeper):** The browser **never sees secret credentials**. Every request goes through a private local gateway that protects keys, removes duplicate articles, and enforces strict *"approved sources only"* rules.
4. **Bottom Row (AI & Private Memory):**
   - **Private Local Storage** keeps conversation transcripts, generated podcasts, and user histories strictly local on the machine (never committed to shared code repositories).
   - **Real-Time Voice & Search AI** retrieves the exact relevant paragraphs from approved reports (RAG — *Retrieval-Augmented Generation*) before answering.
   - **Script & Multi-Speaker Audio AI** converts those same approved reports into natural two-host audio briefings.

---

## How Everyday Tasks Flow End-to-End

```mermaid
sequenceDiagram
    participant User as Business User
    participant Studio as InvestorGPT App
    participant Gate as Secure Local Gateway
    participant KB as Approved Research (RAG)
    participant AI as Voice / Podcast AI
    participant Store as Local User History

    Note over User,Store: Flow A — Live Voice or Text Question
    User->>Studio: Asks a question (voice or typed)
    Studio->>Gate: Secure session request (no exposed keys)
    Gate->>AI: Connects live conversation
    AI->>KB: Looks up matching passages in approved reports
    KB-->>AI: Returns verified excerpts only
    AI-->>Studio: Speaks / streams concise, cited answer
    Studio->>Store: Saves prompt, interruptions & reply under user

    Note over User,Store: Flow B — 2-Minute Podcast Briefing
    User->>Studio: Picks topic, sources & two host voices
    Studio->>Gate: Requests grounded dialogue & audio
    Gate->>AI: Writes script strictly from selected reports
    AI-->>Gate: Returns multi-speaker studio audio
    Gate->>Store: Saves audio copy & transcript under user
    Store-->>User: Instant replay & download anytime
```

---

## Key Business & Governance Pillars

| Pillar | How InvestorGPT Protects the Business |
| :--- | :--- |
| **Strict Source Grounding** | Answers are anchored to attached approved reports and uploaded local documents — **no unverified web guesses** and **no research from outside competitors**. |
| **No Personalized Advice Risk** | Built-in guardrails clarify that outputs summarize published research rather than offering personalized financial advice or exact investment allocations. |
| **Credential Protection** | All AI service keys stay strictly on the server/gateway layer — never exposed in the browser bundle or shared code repository. |
| **Private Per-User History** | Conversations, interruptions, transcripts, and generated `.wav` podcasts are stored locally per user ID inside an ignored private folder (`data/`). |
| **Duplicate Prevention** | Articles are automatically checked by URL, title, and content fingerprint so the knowledge base stays clean and concise. |
| **Future-Ready Architecture** | The user interface is vendor-neutral and decoupled from underlying AI providers — models or storage databases can be upgraded or swapped without retraining users. |
