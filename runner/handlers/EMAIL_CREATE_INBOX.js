export const command = 'EMAIL_CREATE_INBOX';

export async function handler(cmd, ctx) {
  try {
    // Interpolate inboxName to support variables and RANDOM_STRING
    const inboxName = ctx.interpolateString(cmd.inboxName);
    const storeAs = cmd.storeAs;

    ctx.log(`Setting up email inbox: ${inboxName}, storing as: ${storeAs}`);

    if (!inboxName) {
      ctx.log('Error: Inbox name is required');
      return ctx.createErrorResponse(cmd, 'missing_inbox_name',
        'Inbox name is required');
    }

    if (!storeAs) {
      ctx.log('Error: Variable name is required to store the email address');
      return ctx.createErrorResponse(cmd, 'missing_variable_name',
        'Variable name is required to store the email address');
    }

    if (!ctx.organizationId) {
      ctx.log('Error: Organization ID is not configured');
      return ctx.createErrorResponse(cmd, 'missing_organization_id',
        'Organization ID is required. Set ORGANIZATION_ID or ORG_ID environment variable.');
    }

    // Call backend to create or get inbox
    ctx.log(`Making request to set up inbox for org: ${ctx.organizationId}`);
    const requestBody = {
      inbox_name: inboxName,
      organization_id: parseInt(ctx.organizationId)
    };

    // Add custom email if provided
    if (cmd.email) {
      const customEmail = ctx.interpolateString(cmd.email);
      requestBody.custom_email = customEmail;
      ctx.log(`Using custom email address: ${customEmail}`);
    }

    const response = await ctx.backend.request({
      method: 'POST',
      path: `/api/v1/runner/test-emails/inboxes`,
      body: requestBody
    });

    // Response contains full_address
    const emailAddress = response.full_address;
    ctx.log(`Inbox ready: ${emailAddress}`);

    // Store in variable
    ctx.log('info', `[EMAIL_CREATE_INBOX STEP] Setting variable '${storeAs}' = '${emailAddress}'`);
    ctx.setVariable(storeAs, emailAddress, 'email_create_inbox_step');
    ctx.log(`✅ Stored email address in variable: ${storeAs} = ${emailAddress}`);

    ctx.log(`SUCCESS: Email inbox ready - inbox: ${inboxName}, address: ${emailAddress}, variable: ${storeAs} (idempotent - safe to re-run)`);

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      message: `Email inbox ready: ${emailAddress}`,
      data: {
        inboxName: inboxName,
        fullAddress: emailAddress,
        variable: storeAs
      }
    };
  } catch (error) {
    ctx.log(`FAILURE: Error setting up inbox: ${error.message}`);
    ctx.log(`Error details - inbox: ${cmd.inboxName}, org: ${ctx.organizationId}, error: ${error.stack || error.message}`);
    return ctx.createErrorResponse(cmd, 'inbox_setup_failed',
      `Failed to set up inbox: ${error.message}`, {
        error: error.message,
        inboxName: cmd.inboxName
      });
  }
}
