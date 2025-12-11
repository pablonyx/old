export const command = 'WAIT_FOR_EMAIL';

export async function handler(cmd, ctx) {
  ctx.log('info', `Starting WAIT_FOR_EMAIL handler`, { commandId: cmd.id, inbox: cmd.inbox });

  try {
    // Interpolate variables in email address
    const emailAddress = ctx.interpolateString(cmd.inbox);
    ctx.log('debug', `Interpolated email address`, { original: cmd.inbox, interpolated: emailAddress });

    if (!emailAddress) {
      ctx.log('error', `Missing email address in WAIT_FOR_EMAIL command`, { commandId: cmd.id });
      return ctx.createErrorResponse(cmd, 'missing_email_address',
        'Email address is required');
    }

    // Extract inbox name from full address
    // Format: org-prefix+inbox-name@keystone-test.com
    const match = emailAddress.match(/\+([^@]+)@/);
    if (!match) {
      ctx.log('error', `Invalid email address format`, {
        commandId: cmd.id,
        emailAddress: emailAddress,
        expectedFormat: 'prefix+inbox@domain.com'
      });
      return ctx.createErrorResponse(cmd, 'invalid_email_format',
        'Invalid email address format. Expected format: prefix+inbox@domain.com', {
          emailAddress: emailAddress
        });
    }
    const inboxName = match[1];
    ctx.log('debug', `Extracted inbox name`, { inboxName: inboxName, emailAddress: emailAddress });

    // Use existing ctx.email.fetchLatest with filtering
    const timeoutMs = (cmd.timeout || 60) * 1000; // Convert seconds to milliseconds
    ctx.log('info', `Configured email wait parameters`, {
      inboxName: inboxName,
      timeoutMs: timeoutMs,
      timeoutSeconds: cmd.timeout || 60,
      filters: {
        from: cmd.fromAddress,
        subject: cmd.subject
      }
    });

    ctx.log('info', `Waiting for email to ${emailAddress} (timeout: ${cmd.timeout || 60}s)`);

    const email = await ctx.email.fetchLatest({
      inbox: inboxName,
      timeout: timeoutMs,
      filter: (email) => {
        ctx.log('debug', `Evaluating email against filters`, {
          emailId: email.id,
          from: email.from_address,
          subject: email.subject,
          filters: {
            from: cmd.fromAddress,
            subject: cmd.subject
          }
        });

        // Apply optional filters
        if (cmd.fromAddress && !email.from_address.toLowerCase().includes(cmd.fromAddress.toLowerCase())) {
          ctx.log('debug', `Email from ${email.from_address} doesn't match filter: ${cmd.fromAddress}`, {
            emailId: email.id,
            actualFrom: email.from_address,
            expectedFrom: cmd.fromAddress
          });
          return false;
        }
        if (cmd.subject && !email.subject.toLowerCase().includes(cmd.subject.toLowerCase())) {
          ctx.log('debug', `Email subject "${email.subject}" doesn't match filter: ${cmd.subject}`, {
            emailId: email.id,
            actualSubject: email.subject,
            expectedSubject: cmd.subject
          });
          return false;
        }

        ctx.log('debug', `Email passed all filters`, {
          emailId: email.id,
          from: email.from_address,
          subject: email.subject
        });
        return true;
      }
    });

    if (!email) {
      ctx.log('error', `Email timeout - no matching email received`, {
        commandId: cmd.id,
        inbox: emailAddress,
        timeoutSeconds: cmd.timeout || 60,
        filters: {
          from: cmd.fromAddress,
          subject: cmd.subject
        }
      });
      return ctx.createErrorResponse(cmd, 'email_timeout',
        `No email received within ${cmd.timeout || 60} seconds`, {
          inbox: emailAddress,
          filters: {
            from: cmd.fromAddress,
            subject: cmd.subject
          }
        });
    }

    ctx.log('info', `Email received successfully`, {
      commandId: cmd.id,
      emailId: email.id,
      from: email.from_address,
      subject: email.subject,
      to: email.to_address,
      receivedAt: email.received_at
    });

    // Store email data in variable for later extraction
    if (cmd.storeAs) {
      const emailData = {
        id: email.id,
        subject: email.subject,
        from: email.from_address,
        to: email.to_address,
        text: email.text,
        html: email.html,
        headers: email.headers,
        received_at: email.received_at
      };

      ctx.log('info', `[WAIT_FOR_EMAIL STEP] Setting variable '${cmd.storeAs}' with email data from ${email.from_address}`);
      ctx.setVariable(cmd.storeAs, emailData, 'wait_for_email_step');
      ctx.log('info', `✅ Email data stored in variable`, {
        commandId: cmd.id,
        variableName: cmd.storeAs,
        emailId: email.id,
        emailSubject: email.subject,
        emailFrom: email.from_address,
        dataKeys: Object.keys(emailData)
      });
    } else {
      ctx.log('debug', `No storeAs variable specified, email data not stored`, { commandId: cmd.id });
    }

    const response = {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      message: `Email received from ${email.from_address}: "${email.subject}"`,
      data: {
        emailId: email.id,
        subject: email.subject,
        from: email.from_address,
        to: email.to_address,
        variable: cmd.storeAs,
        receivedAt: email.received_at
      }
    };

    ctx.log('info', `WAIT_FOR_EMAIL completed successfully`, {
      commandId: cmd.id,
      emailId: email.id,
      responseStatus: response.status,
      storedVariable: cmd.storeAs
    });

    return response;
  } catch (error) {
    ctx.log('error', `WAIT_FOR_EMAIL handler failed`, {
      commandId: cmd.id,
      inbox: cmd.inbox,
      error: error.message,
      stack: error.stack
    });

    return ctx.createErrorResponse(cmd, 'email_wait_failed',
      `Failed to wait for email: ${error.message}`, {
        error: error.message,
        inbox: cmd.inbox
      });
  }
}
