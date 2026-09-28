// Use an attachment for long answers instead of truncating code or flooding
// the channel. Discord supports Buffer attachments through the installed SDK.
export function discordMessagePayload(message) {
    const text = String(message ?? '');
    const allowedMentions = { parse: [], repliedUser: false };
    if (text.length <= 1900) return { content: text, allowedMentions };
    return {
        content: `MAX's full response is attached (${text.length.toLocaleString()} characters).`,
        files: [{ attachment: Buffer.from(text, 'utf8'), name: 'max-response.md' }],
        allowedMentions
    };
}
