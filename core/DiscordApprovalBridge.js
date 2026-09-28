import { randomBytes } from 'node:crypto';

// A button is bound to one pending request, not merely to a job. Old buttons
// cannot approve a later destructive step in that same job.
export class DiscordApprovalBridge {
    constructor(max, send, authorize) {
        this.max = max;
        this.send = send;
        this.authorize = authorize;
        this.requests = new Map();
        this.onApproval = data => this.publish(data).catch(err => {
            console.warn('[Discord] Approval delivery failed:', err.message);
        });
        max.agentLoop.on('approvalNeeded', this.onApproval);
    }

    dispose() {
        this.max.agentLoop.off('approvalNeeded', this.onApproval);
        this.requests.clear();
    }

    async publish(data) {
        if (data.source !== 'discord' || !data.channelId || !data.jobId
            || data.environment === 'test' || data.visibility === 'internal') return;
        for (const [token, request] of this.requests) {
            if (request.timeoutAt <= Date.now()) this.requests.delete(token);
        }
        const token = randomBytes(12).toString('hex');
        this.requests.set(token, data);
        const summary = data.params?.command || data.params?.filePath || data.params?.path || '';
        const safeSummary = String(summary).replace(/```/g, '').slice(0, 500);
        try {
            await this.send(data.channelId, {
                content: `Approval needed for **${data.tool}.${data.action}**\nJob: \`${data.jobId}\`, step ${data.step}\n${safeSummary ? `Target/command:\n\`\`\`\n${safeSummary}\n\`\`\`\n` : ''}Expires <t:${Math.floor(data.timeoutAt / 1000)}:R>. Only a configured MAX operator can approve.`,
                allowedMentions: { parse: [] },
                components: [{ type: 1, components: [
                    { type: 2, style: 3, label: 'Approve this step', custom_id: `maxapprove:${token}:allow` },
                    { type: 2, style: 4, label: 'Deny', custom_id: `maxapprove:${token}:deny` }
                ] }]
            });
        } catch (err) {
            this.requests.delete(token);
            throw err;
        }
        return token;
    }

    resolve(token, decision, userId) {
        if (!this.authorize(userId)) return { success: false, error: 'Only a configured MAX operator can approve tool actions.' };
        if (!['allow', 'deny'].includes(decision)) return { success: false, error: 'Invalid approval decision.' };
        const request = this.requests.get(token);
        if (!request) return { success: false, error: 'This approval control is expired or already used.' };
        const pending = this.max.agentLoop.getPendingApproval(request.jobId);
        if (request.timeoutAt <= Date.now() || !pending || pending.requestId !== request.requestId || pending.requestedAt !== request.requestedAt
            || pending.step !== request.step || pending.tool !== request.tool || pending.action !== request.action) {
            this.requests.delete(token);
            return { success: false, error: 'This request is no longer pending. No action was approved.' };
        }
        const method = decision === 'allow' ? 'approve' : 'deny';
        const result = this.max.agentLoop[method](request.jobId, {
            step: request.step, tool: request.tool, action: request.action
        });
        if (result?.success) this.requests.delete(token);
        return result;
    }
}
