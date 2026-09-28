import { discordMessagePayload } from '../../../core/DiscordMessagePayload.js';

test('short messages preserve formatting and disable generated mentions', () => {
    const payload = discordMessagePayload('```py\n    print(x)\n``` @everyone');
    expect(payload.content).toContain('    print(x)');
    expect(payload.allowedMentions.parse).toEqual([]);
});

test('long answers are attached byte-for-byte, including Unicode', () => {
    const text = '```js\n' + '  console.log("⚡");\n'.repeat(200) + '```';
    const payload = discordMessagePayload(text);
    expect(payload.content.length).toBeLessThan(2000);
    expect(payload.files[0].attachment.toString('utf8')).toBe(text);
    expect(payload.files[0].name).toBe('max-response.md');
});
