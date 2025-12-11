import { DEMO_FLOWS, DEMO_BUGS, DEMO_TESTS, simulateDelay, getRandomSubset } from './demoData';
import { DEMO_MODE, DEMO_PREFILLED_MODE } from '@/lib/constants';

// Store for demo state
const demoState = {
  scoutRuns: new Map<string, any>(),
  userFlows: new Map<string, any>(),
  swarmJobs: new Map<string, any>(),
  flowRuns: new Map<string, any>(),
  bugs: new Map<string, any>()
};

// Initialize prefilled demo data if DEMO_PREFILLED_MODE is true
if (DEMO_PREFILLED_MODE) {
  // Add a selection of predefined flows (8-10 flows from different categories)
  const prefilledFlows = [
    ...DEMO_FLOWS['end-to-end'].slice(0, 3),
    ...DEMO_FLOWS['features'].slice(0, 4),
    ...DEMO_FLOWS['integration'].slice(0, 3)
  ];

  prefilledFlows.forEach(flow => {
    demoState.userFlows.set(flow.id, {
      ...flow,
      created_at: new Date(Date.now() - Math.random() * 24 * 60 * 60 * 1000).toISOString() // Random time in last 24 hours
    });
  });
}

// Intercept scout run creation
export async function createDemoScoutRun(data: any) {
  if (!DEMO_MODE) return null;

  await simulateDelay();

  const scoutRun = {
    id: `demo-scout-${Date.now()}`,
    entry_url: data.entry_url || 'https://demo.app',
    status: 'running',
    created_at: new Date().toISOString(),
    pages_discovered: 0,
    max_pages: data.max_pages || 50
  };

  demoState.scoutRuns.set(scoutRun.id, scoutRun);

  // Simulate scout progress
  setTimeout(async () => {
    for (let i = 1; i <= 5; i++) {
      await simulateDelay();
      scoutRun.pages_discovered = i * 10;
      if (i === 5) {
        scoutRun.status = 'completed';
      }
    }
  }, 100);

  return scoutRun;
}

// Intercept flow synthesis
export async function synthesizeDemoFlows(scoutRunId: string, params: any) {
  if (!DEMO_MODE) return null;

  // Return immediately with status
  const response = {
    status: 'started',
    flows_created: 0,
    scout_run_id: scoutRunId
  };

  // Simulate progressive flow generation in background
  setTimeout(async () => {
    // Clear existing flows first (unless in prefilled mode)
    if (!DEMO_PREFILLED_MODE) {
      demoState.userFlows.clear();
    }

    // Determine flow type based on max_flows parameter
    let flowType: 'end-to-end' | 'features' | 'integration' = 'end-to-end';
    if (params.max_flows > 20) flowType = 'features';
    else if (params.max_flows > 10 && params.max_flows <= 20) flowType = 'integration';

    const allFlows = DEMO_FLOWS[flowType];
    const selectedFlows = getRandomSubset(allFlows, params.max_flows || 10);

    // Add flows progressively
    for (let i = 0; i < selectedFlows.length; i++) {
      await simulateDelay(); // Delay between each flow
      const flow = { ...selectedFlows[i], created_at: new Date().toISOString() };
      demoState.userFlows.set(flow.id, flow);
    }

    response.status = 'completed';
    response.flows_created = selectedFlows.length;
  }, 100);

  return response;
}

// Get demo flows
export async function getDemoFlows() {
  if (!DEMO_MODE && !DEMO_PREFILLED_MODE) return null;

  await simulateDelay();

  const flows = Array.from(demoState.userFlows.values());
  return flows;
}

// Get single flow
export async function getDemoFlow(flowId: string) {
  if (!DEMO_MODE && !DEMO_PREFILLED_MODE) return null;

  await simulateDelay();

  return demoState.userFlows.get(flowId) ||
         DEMO_FLOWS['end-to-end'].find(f => f.id === flowId) ||
         DEMO_FLOWS['features'].find(f => f.id === flowId) ||
         DEMO_FLOWS['integration'].find(f => f.id === flowId);
}

// Create swarm execution
export async function createDemoSwarmExecution(suiteId: number, data: any) {
  if (!DEMO_MODE) return null;

  await simulateDelay();

  const swarmJob = {
    swarm_job_id: `demo-swarm-${Date.now()}`,
    suite_id: suiteId,
    status: 'running',
    flow_ids: data.flow_ids,
    agent_count: data.iterations_per_flow || 10,
    personas: data.personas || ['speed_demon', 'mobile_thumb', 'careful_reader', 'chaos_user'],
    created_at: new Date().toISOString(),
    bugs_found: 0,
    flows_completed: 0,
    total_flows: data.flow_ids.length
  };

  demoState.swarmJobs.set(swarmJob.swarm_job_id, swarmJob);

  // Simulate swarm execution progress
  simulateSwarmExecution(swarmJob);

  return swarmJob;
}

// Simulate swarm execution with bugs
async function simulateSwarmExecution(swarmJob: any) {
  const totalRuns = swarmJob.flow_ids.length * swarmJob.personas.length * swarmJob.agent_count;
  let completedRuns = 0;

  for (const flowId of swarmJob.flow_ids) {
    for (const persona of swarmJob.personas) {
      for (let i = 0; i < swarmJob.agent_count; i++) {
        await simulateDelay();

        completedRuns++;
        const progress = completedRuns / totalRuns;

        // Randomly discover bugs
        if (Math.random() < 0.1) { // 10% chance of bug
          const bug = getRandomSubset(DEMO_BUGS.filter(b => b.flow_id === flowId), 1)[0];
          if (bug) {
            const newBug = { ...bug, id: `bug-${Date.now()}-${Math.random()}`, persona };
            demoState.bugs.set(newBug.id, newBug);
            swarmJob.bugs_found++;
          }
        }

        // Update progress
        swarmJob.flows_completed = Math.floor(progress * swarmJob.total_flows);

        if (completedRuns >= totalRuns) {
          swarmJob.status = 'completed';
        }
      }
    }
  }
}

// Get swarm jobs
export async function getDemoSwarmJobs() {
  if (!DEMO_MODE) return null;

  await simulateDelay();

  return Array.from(demoState.swarmJobs.values());
}

// Generate test from flow
export async function generateDemoTest(flowId: string, suiteId: number) {
  if (!DEMO_MODE) return null;

  // await simulateDelay();

  const flow = await getDemoFlow(flowId);
  const testTemplate = DEMO_TESTS[flowId as keyof typeof DEMO_TESTS] || DEMO_TESTS.default;

  const draftTest: any = {
    id: Date.now(),
    job_id: `demo-draft-${Date.now()}`,
    goal: flow?.title || testTemplate.test_name,
    base_url: null,
    status: 'completed' as const,
    error_message: null,
    clarification_question: null,
    test_yaml: null,
    test_json: {
      name: flow?.title || testTemplate.test_name,
      description: flow?.description || testTemplate.description,
      steps: testTemplate.steps
    },
    agent_trace: null,
    suite_id: suiteId,
    created_by_id: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    duration_ms: 3000
  };

  return draftTest;
}
