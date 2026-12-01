import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source = await readFile('web/app.js', 'utf8');
const start = source.indexOf('function guestbookErrorMessage(');
const end = source.indexOf('async function loadEntries(');
let response;
const context = vm.createContext({
  config: { graphqlEndpoint: 'https://example.test/graphql', apiKey: 'public-test-key' },
  AbortSignal, fetch: async () => response
});
vm.runInContext(source.slice(start, end), context);
for (const status of [401, 403]) {
  response = { status, ok: false, json: async () => ({ errors: [{ errorType: 'UnauthorizedException' }] }) };
  await assert.rejects(context.graphql('query {}'), error => error.kind === 'auth');
}
response = { status: 200, ok: true, json: async () => ({ data: null, errors: [{ errorType: 'ValidationError' }] }) };
await assert.rejects(context.graphql('mutation {}'), error => error.kind === 'validation');
response = { status: 502, ok: false, json: async () => { throw new SyntaxError('HTML gateway response'); } };
await assert.rejects(context.graphql('query {}'), error => error.kind === 'service');
response = { status: 200, ok: true, json: async () => ({ data: { listGuestbook: [] } }) };
assert.equal((await context.graphql('query {}')).listGuestbook.length, 0);
assert.match(context.guestbookErrorMessage({ kind: 'auth' }, '조회'), /인증/);
assert.match(context.guestbookErrorMessage({ name: 'TimeoutError' }, '등록'), /중복 등록/);
// Browser-restored text must have a correct count even without an input event.
const count = { textContent: '0 / 200' };
const events = {};
const countContext = vm.createContext({ message: { value: '확인', addEventListener() {} }, document: { querySelector: () => count }, window: { addEventListener: (type, callback) => { events[type] = callback; } } });
vm.runInContext(source.slice(source.indexOf('function updateMessageCount('), start), countContext);
assert.equal(count.textContent, '2 / 200');
countContext.message.value = '복원된 글'; events.pageshow();
assert.equal(count.textContent, '5 / 200');
console.log('PASS: 401/403 auth, GraphQL validation, invalid JSON, successful query, uncertain mutation timeout, restored input character count.');
