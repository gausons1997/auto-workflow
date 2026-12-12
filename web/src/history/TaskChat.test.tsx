import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HistoryPage } from './HistoryPage.js';

const source = { id: 'latest', agent: 'codex', deviceId: 'local', cwd: '/repo', title: '上次讨论', updatedAt: '2026-10-01' };
const projects = [{ id: 'other', agent: 'codex', deviceId: 'local', cwd: '/other' }, { id: 'repo', agent: 'codex', deviceId: 'local', cwd: '/repo' }];
let taskNumber = 0;
function mount(sessions = [source], options: { viewer?: boolean; retry?: boolean; committed?: boolean; missing?: boolean } = {}) {
  location.hash = '#history';
  sessionStorage.setItem('bugflow.sessionToken', 'test-token');
  const taskId = `task-${++taskNumber}`;
  const task = { id: taskId, title: '继续登录优化', revision: 9, contextVersion: 3, status: 'ready', content: '保留 **登录入口**', sessionIds: options.missing ? ['missing'] : sessions.map(item => item.id) };
  const writes: Record<string, unknown>[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/bootstrap') return Response.json({ permissions: options.viewer ? ['read'] : ['work.execute'] });
    if (url === '/api/task-center') {
      const committed = options.committed && writes.length ? [{ ...source, id: 'created', createRequestId: writes[0].requestId }] : [];
      return Response.json({ tasks: [{ ...task, sessionIds: [...task.sessionIds, ...committed.map(item => item.id)] }], sessions: [...sessions, ...committed], executions: [], handoffs: [] });
    }
    if (url === '/api/task-center/codex') return Response.json({ projects });
    if (url.startsWith('/api/agent-sessions/')) return Response.json({ messages: [{ role: 'user', text: '<script>历史要求</script>' }], total: 1 });
    if (url === '/api/task-center/continue') {
      writes.push(JSON.parse(String(init?.body)));
      if (options.retry && writes.length === 1) return Response.json({ message: '网络暂不可用' }, { status: 503 });
      return Response.json({ sessionId: 'created', taskId });
    }
    throw new Error(url);
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[`/history/task/${taskId}`]}><Routes>
    <Route path="/history/task/:taskId" element={<HistoryPage taskId={taskId} />} />
    <Route path="/history/created" element={<h1>接续成功</h1>} />
  </Routes></MemoryRouter></QueryClientProvider>);
  return { fetchMock, writes, taskId, user: userEvent.setup() };
}

describe('TaskChat', () => {
  afterEach(() => { cleanup(); sessionStorage.clear(); location.hash = ''; vi.unstubAllGlobals(); });

  it('defaults to the most recently updated source and only reads the transcript on demand', async () => {
    const { fetchMock, writes, taskId, user } = mount([source, { ...source, id: 'older', title: '较早讨论', updatedAt: '2026-09-01' }], { retry: true });
    const input = await screen.findByRole('textbox', { name: '发送消息' });
    const send = screen.getByRole('button', { name: '发送消息' });
    expect(send).toHaveProperty('disabled', true);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(fetchMock.mock.calls.some(([url, init]) => url.startsWith('/api/agent-sessions/') || init?.method === 'POST')).toBe(false);
    await user.type(input, '检查登录');
    await user.click(screen.getByRole('button', { name: /查看历史上下文.*上次讨论/ }));
    expect(await screen.findByText('<script>历史要求</script>')).toBeTruthy();
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByText('登录入口')).toBeTruthy();
    await user.click(send);
    expect(await screen.findByText(/网络暂不可用/)).toBeTruthy();
    expect(input).toHaveProperty('value', '检查登录');
    await user.click(send);
    expect(await screen.findByText('接续成功')).toBeTruthy();
    expect(writes[0]).toMatchObject({ taskId, revision: 9, sourceSessionId: source.id, projectId: 'repo', cwd: '/repo', message: '检查登录', requestId: expect.stringMatching(/^[a-f0-9-]{36}$/) });
    expect(writes).toEqual([writes[0], writes[0]]);
  });

  it('opens a confirmed session after a lost response without sending again', async () => {
    const { user, writes } = mount([source], { retry: true, committed: true });
    await user.type(await screen.findByRole('textbox', { name: '发送消息' }), '继续检查');
    await user.click(screen.getByRole('button', { name: '发送消息' }));
    expect(await screen.findByText('接续成功')).toBeTruthy();
    expect(writes).toHaveLength(1);
  });

  it('discloses missing history and supports continuing with the task alone via keyboard', async () => {
    const { user, writes } = mount([], { missing: true });
    expect(await screen.findByText(/关联会话无法读取/)).toBeTruthy();
    await user.type(screen.getByRole('textbox', { name: '发送消息' }), '继续{Control>}{Enter}{/Control}');
    expect(await screen.findByText('接续成功')).toBeTruthy();
    expect(writes).toMatchObject([{ sourceSessionId: '', message: '继续' }]);
  });

  it('does not silently switch the agent and keeps the message while changing source', async () => {
    const { user, writes } = mount([{ ...source, agent: 'claude' }]);
    await screen.findByText(/来源设备或 Agent 不可用/);
    await user.type(screen.getByRole('textbox', { name: '发送消息' }), '执行检查');
    expect(screen.getByRole('button', { name: '发送消息' })).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('button', { name: /查看历史上下文/ }));
    await user.selectOptions(screen.getByRole('combobox', { name: '接续来源' }), '');
    expect(screen.getByRole('textbox', { name: '发送消息' })).toHaveProperty('value', '执行检查');
    expect(writes).toHaveLength(0);
  });

  it('prevents sending from a read-only deep link', async () => {
    const { fetchMock } = mount([], { viewer: true });
    expect(await screen.findByText(/只读成员/)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/task-center/codex')).toBe(false);
  });
});
