# Voice Studio — ElevenLabs Agent Console

A React + TypeScript voice conversation studio built with [`@elevenlabs/react`](https://elevenlabs.io/docs/eleven-agents/libraries/react) and visual components inspired by [ElevenLabs UI](https://ui.elevenlabs.io/docs).

Connect directly to your personal ElevenLabs workspace and talk back-and-forth with your deployed voice agent over speakers or headphones — complete with natural **turn-taking**, **live barge-in interruption handling**, **audio device routing**, and a **real-time transcript**.

> For a non-technical, executive-friendly overview of how the system works, see [ARCHITECTURE.md](ARCHITECTURE.md).

## Features

- **Workspace & Agent Integration**
  - **Public Agent mode**: Paste any public `agent_id` and start speaking immediately.
  - **Private Workspace mode**: Uses a local Vite API proxy middleware (`/api/agents`, `/api/conversation-token`, `/api/signed-url`) so your `xi-api-key` stays off the frontend bundle.
  - Browse, search, and select agents deployed in your personal ElevenLabs workspace.
  - Supports both **WebRTC** (recommended for echo cancellation & lowest latency) and **WebSocket** transports.
  - Optional `userId` and `dynamicVariables` JSON passed straight into the session.
- **Natural Back-to-Back Conversation & Interruption Handling**
  - Real-time turn-taking state pill (`Standby` → `Listening` → `Your turn` → `Agent turn` → `Barge-in detected`).
  - Live **VAD (Voice Activity Detection)** meter, **interruption counter**, **ping latency**, and **LLM context usage** telemetry.
  - Handles `onInterruption` and `onAgentResponseCorrection` — flags interrupted agent bubbles and updates trimmed text cleanly.
  - Built-in expandable text composer calls `sendUserActivity()` while you type so the agent pauses and waits.
- **Rich ElevenLabs UI Visuals**
  - **Orb**: Custom audio-reactive WebGL GLSL shader sphere responding smoothly to agent state and real-time voice amplitude (with CSS fallback).
  - **BarVisualizer**: Toggleable multiband frequency visualizer powered by `getInputByteFrequencyData()` / `getOutputByteFrequencyData()`.
  - **LiveWaveform**: Scrolling canvas waveform docked inside the floating `ConversationBar`.
  - **Transcript**: Composable message bubbles with streaming agent preview, timestamps, interruption/adjustment badges, copy/export JSON, and thumbs up/down feedback (`sendFeedback`).
  - **Dark & Light themes**.
- **Speaker / Headphone & Mic Controls**
  - Live microphone switching (`changeInputDevice`) and speaker/headphone routing (`changeOutputDevice` where `setSinkId` is supported).
  - Volume slider, quick speaker mute, and keyboard shortcut **`M`** to mute/unmute microphone.

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Configure your personal workspace (optional for public agents)

Copy `.env.example` to `.env.local` and fill in your ElevenLabs credentials:

```bash
ELEVENLABS_API_KEY=sk_your_api_key_here
VITE_ELEVENLABS_AGENT_ID=agent_your_agent_id_here
```

> `.env.local` is gitignored and read **only** by the local server proxy middleware in `vite.config.ts`. You can also enter a session API key or public Agent ID directly in the **Workspace** drawer inside the app.

### 3. Run the development server

```bash
npm run dev
```

Open the printed local URL in Chrome or Edge (recommended for full `setSinkId` speaker/headphone switching and WebRTC acoustic echo cancellation).

## Scripts

- `npm run dev` — Start Vite dev server with local `/api/*` ElevenLabs proxy middleware
- `npm run typecheck` — Run TypeScript strict type-checking
- `npm run build` — Type-check and build production bundle into `dist/`
- `npm run preview` — Preview the production build with the local `/api/*` proxy middleware

## Project Structure

```text
src/
├── App.tsx                       # ConversationProvider + granular hooks + main studio layout
├── lib/
│   ├── elevenlabs-api.ts         # Local /api/* helpers (agents, token, signed URL, health)
│   └── utils.ts                  # Formatting & class-name helpers
├── hooks/
│   └── useAudioDevices.ts        # Enumerates & tracks mic/speaker devices
├── types/
│   └── voice.ts                  # Shared TypeScript interfaces
└── components/
    ├── ui/
    │   ├── orb.tsx               # WebGL GLSL shader Orb visualizer
    │   ├── bar-visualizer.tsx    # Real-time frequency band visualizer
    │   ├── live-waveform.tsx     # Canvas scrolling audio waveform
    │   ├── conversation-bar.tsx  # Floating call controls + text composer
    │   ├── message.tsx           # Composable user/agent/system messages
    │   ├── response.tsx          # Markdown-lite response renderer
    │   ├── shimmering-text.tsx   # Animated status shimmer label
    │   ├── voice-button.tsx      # Tactile voice state button
    │   └── button.tsx            # Button variants
    ├── WorkspaceDrawer.tsx       # Workspace API key, agent browser & session config
    ├── AudioSettingsPanel.tsx    # Mic/headphone selector, volume & barge-in tips
    ├── TranscriptPanel.tsx       # Live back-to-back transcript, feedback & JSON export
    └── TurnActivityStrip.tsx     # VAD meter, interrupts, ping, context usage & event log
```

## Production Deployment Note

The `/api/*` routes inside `vite.config.ts` run during `npm run dev` and `npm run preview` for local personal use. If you deploy the static `dist/` build to a remote host, replicate those 3 small endpoints (`/api/agents`, `/api/conversation-token`, `/api/signed-url`) in a backend or serverless function so your `ELEVENLABS_API_KEY` remains strictly server-side.
