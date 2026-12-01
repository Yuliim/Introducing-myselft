const config = window.APP_CONFIG || {};
const projects = [
  ['ICE STOCK', '재고 관리 프로젝트입니다. 실제 구현 내용과 담당 역할은 자료 확인 후 공개합니다.'],
  ['대학 물품관리 시스템', '대학 물품 관리 프로젝트입니다. 실제 구현 내용과 담당 역할은 자료 확인 후 공개합니다.'],
  ['섬 여행 앱', '섬 여행 애플리케이션 프로젝트입니다. 실제 구현 내용과 담당 역할은 자료 확인 후 공개합니다.']
];
const dialog = document.querySelector('#project-dialog');
document.querySelectorAll('[data-project]').forEach(button => button.addEventListener('click', () => {
  const project = projects[Number(button.dataset.project)];
  document.querySelector('#dialog-title').textContent = project[0];
  document.querySelector('#dialog-description').textContent = project[1];
  dialog.showModal();
}));
document.querySelector('#close-dialog').addEventListener('click', () => dialog.close());
const contacts = document.querySelector('#contact-links');
for (const [label, value, prefix] of [['이메일', config.email, 'mailto:'], ['GitHub', config.github, '']]) {
  const valid = value && (prefix ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) : /^https:\/\/github\.com\/[\w-]+\/?$/.test(value));
  const element = document.createElement(valid ? 'a' : 'p');
  element.textContent = valid ? label : `${label} 주소 확인 중`;
  if (valid) { element.href = prefix + value; if (!prefix) { element.target = '_blank'; element.rel = 'noopener noreferrer'; } }
  contacts.append(element);
}
const form = document.querySelector('#guestbook-form');
const status = document.querySelector('#status');
const entries = document.querySelector('#entries');
let loadVersion = 0;
const confirmedEntries = new Map();
const ready = /^https:\/\/.+\.appsync-api\..+\.amazonaws\.com\/graphql$/.test(config.graphqlEndpoint || '') && !!config.apiKey;
const message = document.querySelector('#message');
function updateMessageCount() {
  document.querySelector('#count').textContent = `${message.value.length} / 200`;
}
message.addEventListener('input', updateMessageCount);
window.addEventListener('pageshow', updateMessageCount);
updateMessageCount();
function guestbookErrorMessage(error, action) {
  if (error.kind === 'auth') return '방명록 인증이 만료되었거나 연결 설정이 올바르지 않습니다. 관리자에게 알려주세요.';
  if (error.kind === 'validation') return '닉네임은 2~20자, 메시지는 1~200자로 입력해주세요. 공백만 입력할 수 없습니다.';
  if (action === '등록' && (error.name === 'TimeoutError' || error.name === 'TypeError')) {
    return '등록 결과를 확인하지 못했습니다. 중복 등록을 피하려면 목록 새로고침으로 확인한 후 다시 시도해주세요. 입력 내용은 유지했습니다.';
  }
  return action === '조회' ? '방명록을 불러오지 못했습니다. 잠시 후 목록 새로고침을 눌러주세요.' : '등록하지 못했습니다. 입력 내용을 유지했으니 잠시 후 다시 시도해주세요.';
}
async function graphql(query, variables = {}) {
  const response = await fetch(config.graphqlEndpoint, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': config.apiKey }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(15000) });
  let result;
  try { result = await response.json(); } catch { result = null; }
  if (!response.ok || result?.errors?.length || !result?.data) {
    const error = new Error('API request failed');
    const types = result?.errors?.map(item => item.errorType) || [];
    error.kind = response.status === 401 || response.status === 403 || types.includes('UnauthorizedException') ? 'auth' : types.includes('ValidationError') ? 'validation' : 'service';
    throw error;
  }
  return result.data;
}
async function loadEntries() {
  if (!ready) { status.textContent = 'AWS 방명록 연결 전입니다. 배포 설정 후 작성과 조회가 활성화됩니다.'; return; }
  const version = ++loadVersion;
  status.textContent = '방명록을 불러오는 중입니다.';
  try {
    const data = await graphql('query { listGuestbook { guestbookId nickname message createdAt } }');
    if (version !== loadVersion) return false;
    // A newly written item can take a moment to appear in the DynamoDB GSI.
    // Keep only server-confirmed mutations until the index includes them.
    for (const entry of data.listGuestbook) confirmedEntries.delete(entry.guestbookId);
    const merged = new Map(data.listGuestbook.map(entry => [entry.guestbookId, entry]));
    for (const [id, entry] of confirmedEntries) merged.set(id, entry);
    const latest = [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.guestbookId.localeCompare(a.guestbookId)).slice(0, 20);
    entries.replaceChildren();
    for (const entry of latest) {
      const li = document.createElement('li');
      const name = document.createElement('strong'); name.textContent = entry.nickname;
      const time = document.createElement('time'); time.dateTime = entry.createdAt; time.textContent = new Date(entry.createdAt).toLocaleString('ko-KR');
      const body = document.createElement('p'); body.textContent = entry.message;
      li.append(name, time, body); entries.append(li);
    }
    status.textContent = latest.length ? '최신 방명록 최대 20건입니다.' : '첫 번째 방명록을 남겨주세요.';
    return true;
  } catch (error) { if (version === loadVersion) status.textContent = guestbookErrorMessage(error, '조회'); return false; }
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  const nickname = form.elements.nickname.value.trim();
  const text = message.value.trim();
  if (nickname.length < 2 || nickname.length > 20 || !text || text.length > 200) { status.textContent = '닉네임은 2~20자, 메시지는 1~200자로 입력해주세요. 공백만 입력할 수 없습니다.'; return; }
  if (!ready) return;
  const button = form.querySelector('button'); button.disabled = true; status.textContent = '등록 중입니다.';
  try {
    const data = await graphql('mutation Add($nickname: String!, $message: String!) { addGuestbook(nickname: $nickname, message: $message) { guestbookId nickname message createdAt } }', { nickname, message: text });
    confirmedEntries.set(data.addGuestbook.guestbookId, data.addGuestbook);
    form.reset(); updateMessageCount();
    const loaded = await loadEntries();
    status.textContent = loaded ? '등록했습니다. 새 글이 목록 맨 위에 반영되었습니다.' : '등록은 완료했지만 목록 조회에 실패했습니다. 목록 새로고침을 눌러주세요.';
  } catch (error) { status.textContent = guestbookErrorMessage(error, '등록'); }
  finally { button.disabled = false; }
});
if (!ready) form.querySelector('button').disabled = true;
document.querySelector('#refresh').addEventListener('click', loadEntries);
loadEntries();
