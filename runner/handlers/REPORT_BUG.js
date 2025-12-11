export const command = 'REPORT_BUG';

export async function handler(cmd, ctx) {
  const { description, severity, reproductionSteps } = cmd;
  
  try {
    // Validate inputs
    if (!description) {
      return ctx.createErrorResponse(cmd, 'missing_description', 'Bug description is required');
    }
    
    if (!severity || !['low', 'medium', 'high', 'critical'].includes(severity)) {
      return ctx.createErrorResponse(cmd, 'invalid_severity', 'Severity must be one of: low, medium, high, critical');
    }
    
    if (!reproductionSteps || !Array.isArray(reproductionSteps) || reproductionSteps.length === 0) {
      return ctx.createErrorResponse(cmd, 'invalid_reproduction_steps', 'Reproduction steps must be a non-empty array of strings');
    }
    
    // Generate a unique job ID for this bug report
    // Use crypto.randomUUID if available (Node 18+), otherwise fallback
    const bugReportId = `bug-${Date.now()}-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().substring(0, 8) : Math.random().toString(36).substr(2, 9)}`;
    
    ctx.log('info', 'Starting bug report capture', { bugReportId, severity, description });
    
    // Capture current page information
    const currentUrl = ctx.page.url();
    const pageTitle = await ctx.page.title();
    
    // Capture screenshot
    let screenshotUrl = null;
    try {
      const screenshot = await ctx.page.screenshot({
        encoding: 'base64',
        fullPage: false,
        type: 'png',
        captureBeyondViewport: false,
        optimizeForSpeed: false
      });
      
      // Upload screenshot to S3 or include as base64
      // TODO: Implement uploadScreenshot helper in ctx
      screenshotUrl = `data:image/png;base64,${screenshot}`;
      
      ctx.log('info', 'Screenshot captured for bug report', { bugReportId });
    } catch (screenshotError) {
      ctx.log('error', 'Failed to capture screenshot', { error: screenshotError.message });
    }
    
    // Capture rrweb recording (last 10 seconds)
    let rrwebUrl = null;
    try {
      // Ensure rrweb is injected
      await ctx.injectRrwebScript();
      
      // Get recent rrweb events (approximately last 10 seconds)
      const currentTime = Date.now();
      const tenSecondsAgo = currentTime - 10000;
      
      // Get all events from the page
      const allEvents = await ctx.page.evaluate(() => {
        // Our injected script stores events in window.__rrweb.events per CLAUDE.md
        return (window.__rrweb && window.__rrweb.events) || window.__rrwebMaster || [];
      });
      
      // Filter events from the last 10 seconds
      const recentEvents = allEvents.filter(event => {
        return event.timestamp >= tenSecondsAgo;
      });
      
      if (recentEvents.length > 0) {
        // Upload rrweb recording if helper is available
        if (ctx.uploadRrwebRecording) {
          rrwebUrl = await ctx.uploadRrwebRecording(bugReportId, recentEvents);
        } else {
          // Store as data URL for now
          ctx.log('warn', 'uploadRrwebRecording not available, storing events inline');
          rrwebUrl = `data:application/json;base64,${Buffer.from(JSON.stringify(recentEvents)).toString('base64')}`;
        }
        ctx.log('info', 'rrweb recording captured for bug report', { 
          bugReportId, 
          eventCount: recentEvents.length,
          duration: currentTime - recentEvents[0].timestamp
        });
      } else {
        ctx.log('warn', 'No rrweb events found in the last 10 seconds');
      }
    } catch (rrwebError) {
      ctx.log('error', 'Failed to capture rrweb recording', { error: rrwebError.message });
    }
    
    // Capture console logs
    let consoleLogs = [];
    try {
      // Get console logs if available
      if (ctx.artefacts && ctx.artefacts.logs) {
        // Filter for console logs from the logs array
        consoleLogs = ctx.artefacts.logs
          .filter(log => log.category === 'console')
          .slice(-50)
          .map(log => ({
            level: log.level,
            message: log.message,
            timestamp: log.timestamp
          }));
      }
    } catch (consoleError) {
      ctx.log('error', 'Failed to capture console logs', { error: consoleError.message });
    }
    
    // Prepare bug report data
    const bugReportData = {
      description,
      severity,
      reproductionSteps,
      url: currentUrl,
      pageTitle,
      evidence: {
        screenshot: screenshotUrl,
        rrweb: rrwebUrl,
        console: consoleLogs
      },
      timestamp: new Date().toISOString(),
      agentName: ctx.agentName || 'unknown',
      runId: ctx.runId,
      swarmJobId: ctx.swarmJobId
    };
    
    // Send bug report to backend
    try {
      // TODO: Implement backend.reportBug method or use HTTP directly
      let response;
      if (ctx.backend && ctx.backend.reportBug) {
        response = await ctx.backend.reportBug(bugReportData);
      } else {
        // Direct HTTP call as fallback
        const fetch = await import('node-fetch');
        const backendUrl = process.env.BACKEND_URL || 'http://localhost:8000';
        const res = await fetch.default(`${backendUrl}/api/v1/swarms/bugs`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Runner-API-Key': process.env.RUNNER_API_KEY || ''
          },
          body: JSON.stringify(bugReportData)
        });
        
        if (!res.ok) {
          throw new Error(`Backend returned ${res.status}: ${await res.text()}`);
        }
        
        response = await res.json();
      }
      
      ctx.log('info', 'Bug report submitted successfully', { 
        bugReportId: response.id,
        severity,
        url: currentUrl
      });
      
      // Emit event for real-time updates
      if (ctx.wsSend) {
        ctx.wsSend(JSON.stringify({
          event: 'bug_found',
          data: {
            id: response.id,
            url: currentUrl,
            severity,
            description,
            thumbnail: screenshotUrl,
            timestamp: new Date().toISOString()
          }
        }));
      }
      
      return {
        status: 'passed',
        message: 'Bug report created successfully',
        bugReportId: response.id,
        evidence: {
          screenshot: screenshotUrl ? 'captured' : 'failed',
          rrweb: rrwebUrl ? 'captured' : 'failed',
          console: consoleLogs.length > 0 ? `${consoleLogs.length} entries` : 'none'
        }
      };
      
    } catch (backendError) {
      ctx.log('error', 'Failed to submit bug report to backend', { 
        error: backendError.message,
        bugReportData 
      });
      
      return ctx.createErrorResponse(cmd, 'backend_submission_failed', 
        `Failed to submit bug report: ${backendError.message}`, {
          bugReportData,
          suggestion: 'Check backend connectivity and authentication'
        });
    }
    
  } catch (e) {
    ctx.log('error', 'REPORT_BUG handler error', { error: e.message, stack: e.stack });
    return ctx.createErrorResponse(cmd, 'report_bug_handler_error', `Unexpected error: ${e.message}`);
  }
}

// Helper function for agents to easily report bugs
export function createReportBugCommand(description, severity, reproductionSteps) {
  return {
    type: 'REPORT_BUG',
    description,
    severity,
    reproductionSteps
  };
}