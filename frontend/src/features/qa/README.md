# Scout → Synth → Swarm UI Implementation

This directory contains the complete UI implementation for the Scout → Synth → Swarm AI QA pipeline.

## Overview

The UI provides a seamless flow through three phases:

1. **Scout Phase**: Autonomous web exploration to discover user journeys
2. **Synth Phase**: AI-powered flow synthesis from exploration data
3. **Swarm Phase**: Parallel testing with multiple personas to find bugs

## Components

### Core Components

- `QADashboard` - Main dashboard with tabs for overview, scout runs, flows, and bugs
- `ScoutProgress` - Displays scout runs with real-time progress updates
- `FlowList` - Shows synthesized flows with multi-select for swarm testing
- `SwarmExecutionPanel` - Real-time monitoring of swarm execution
- `FlowSuccessMatrix` - Results grid showing success rates per flow/persona
- `BugBoard` - Discovered bugs with severity and reproduction info

### Dialog Components

- `ScoutRunDialog` - Configure and start new scout runs
- `FlowSynthesisDialog` - Synthesize flows from completed scout runs
- `SwarmConfigDialog` - Configure personas and parameters for swarm testing

## API Integration

The implementation follows the established pattern:

1. **API Layer** (`api/index.ts`) - Direct HTTP calls to backend endpoints
2. **React Query Hooks** (`hooks/`) - Data fetching with caching and optimistic updates
3. **Type Safety** - Types will be auto-generated once `make openapi && make fop` is run

## User Journey

1. User starts a scout run → Real-time progress shown
2. When complete, "Synthesize Flows" button appears
3. AI analyzes and extracts flows → Auto-navigates to flows tab
4. User selects flows and configures swarm test
5. Real-time execution monitoring with bug discovery
6. Results shown in success matrix and bug board

## Pending Backend Integration

Once the backend is running:

```bash
make openapi  # Generate OpenAPI spec
make fop      # Generate TypeScript client
```

Then update `api/index.ts` to use the generated SDK instead of direct HTTP calls.
