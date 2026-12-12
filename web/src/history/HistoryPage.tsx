import { PageHeading } from '../components/PageHeading.js';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import styles from './HistoryPage.module.css';
import { apiRequest, hasSessionToken } from '../api/client.js';
import { HistoryComposer } from './HistoryComposer.js';
import { InheritedContext } from './InheritedContext.js';
import { HistoryTranscript } from './HistoryTranscript.js';
import { canContinueHistory } from './historyCapabilities.js';
import type { HistoryMessage, Session, TaskCenterData } from '../../../shared/taskTypes.js';
import { useTaskCenterUpdates } from '../tasks/taskCenterUpdates.js';
import type { InheritedContextInfo } from '../../../shared/contextPreviewTypes.js';

interface HistorySession extends Session { createdAt: string; messageCount: number }
interface HistoryDetailResponse { session: HistorySession; messages: HistoryMessage[]; total: number; inherited?: InheritedContextInfo }
interface HistoryProvider { id: string; label: string; status: string; skipped?: number }
interface HistoryWorkspace { path: string; count: number }
interface HistoryListResponse {
  offset: number; limit: number; total: number; scope: string; providers: HistoryProvider[];
  workspaces: HistoryWorkspace[]; sessions: HistorySession[];
}
interface HistoryFilters { offset: number; agent: string; query: string; workspace: string }
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const statusLabels: Record<string, string> = { ready: '等待输入', preparing: '正在准备上下文', queued: '等待执行', launching: '正在连接', running: '正在回复', waiting: '等待处理', failed: '执行失败', completed: '本轮结束', interrupted: '已中断', error: '发生错误', unknown: '运行状态未知' };
const sourceLabels: Record<string, string> = { available: '可读取', missing: '未找到历史目录', unconfigured: '未配置', error: '无法读取目录' };
const statusLabel = (value: unknown) => statusLabels[String(value)] || '运行状态未知';
const time = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('zh-CN') : '时间未知';
const directoryName = (value: string | undefined) => value?.split('/').filter(Boolean).at(-1) || '未知工作区';

function RefreshIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 5v6h-6M3 19v-6h6M20.5 10A8.5 8.5 0 0 0 5 7m-1.5 7A8.5 8.5 0 0 0 19 17" /></svg>;
}

function HistoryDetail({ id, canExecute }: { id: string; canExecute: boolean }) {
  const [synced, setSynced] = useState<HistoryDetailResponse | null>(null);
  const detail = useInfiniteQuery({
    queryKey: ['history', 'detail', id],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => apiRequest<HistoryDetailResponse>(`/api/agent-sessions/${encodeURIComponent(id)}?offset=${pageParam}&limit=100`, { signal }),
    getNextPageParam: (lastPage, pages) => {
      const count = pages.reduce((total, page) => total + page.messages.length, 0);
      return count < lastPage.total && lastPage.messages.length ? count : undefined;
    }
  });
  useEffect(() => { setSynced(null); }, [detail.dataUpdatedAt]);
  const first = synced || detail.data?.pages[0];
  const session = first?.session;
  const loadedMessages = detail.data?.pages.flatMap(page => page.messages) || [];
  const messages = synced?.messages || loadedMessages;

  const syncHistory = async (currentId: string) => {
    const all: HistoryMessage[] = [];
    let page: HistoryDetailResponse;
    do {
      page = await apiRequest<HistoryDetailResponse>(`/api/agent-sessions/${encodeURIComponent(currentId)}?offset=${all.length}&limit=200`);
      all.push(...page.messages);
    } while (all.length < page.total && page.messages.length);
    setSynced({ ...page, messages: all });
    return all;
  };

  if (detail.isPending) return <div className="history-detail" role="status">正在读取会话…</div>;
  if (detail.isError || !first || !session) return <div className="history-detail" role="alert">加载失败：{errorMessage(detail.error)} <button className="button secondary" type="button" onClick={() => detail.refetch()}>重试</button></div>;
  const duration = Math.max(0, Date.parse(session.updatedAt) - Date.parse(session.createdAt));
  const durationText = Number.isFinite(duration) ? `${Math.floor(duration / 60000)} 分钟 ${Math.floor(duration / 1000) % 60} 秒` : '未知';
  const canContinue = canExecute && canContinueHistory(session);
  const range = session.syncedRange;

  return <div className="history-detail" aria-live="polite">
    <header className="history-chat-header">
      <div><h2>{session.title}</h2><span>{session.agentLabel} · {directoryName(session.cwd)}</span></div><span className="history-readonly">{canContinue ? '可续聊' : '只读'}</span>
      <button className={styles.mobileAction} type="button" aria-label="刷新当前会话" disabled={detail.isFetching} onClick={() => void detail.refetch()}><RefreshIcon /></button>
    </header>
    <div className="history-chat-scroll"><div className="history-chat-content">
      <details className="history-session-info"><summary>会话信息<span>›</span></summary><dl className="history-info">
        <dt className={styles.mobileTitle}>会话标题</dt><dd className={styles.mobileTitle}>{session.title}</dd>
        <dt>会话 ID</dt><dd>{session.sessionId || session.id}</dd><dt>工作目录</dt><dd>{session.workspaces?.join('、') || session.cwd || '未知'}</dd>
        <dt>模型 / 分支</dt><dd>{session.model || '未知'} / {session.branch || '未知'}</dd><dt>记录状态</dt><dd>{statusLabel(session.status)}</dd>
        <dt>创建 / 更新</dt><dd>{time(session.createdAt)} / {time(session.updatedAt)}</dd>
        <dt>会话跨度</dt><dd>{durationText}</dd>
      </dl></details>
      {session.recordMode === 'synced' && range && <details className="history-record-status"><summary>已同步 {first.total} / {range.total} 条记录</summary><p>{first.total ? `已同步第 ${range.offset + 1}–${range.offset + first.total} 条，共 ${range.total} 条记录。` : '此远程会话暂无可显示的记录。'}{session.partial ? '当前展示已同步内容，完整历史请在来源设备查看。' : ''}{range.truncated ? '部分文本或图片超过同步上限或无法预览，已标注缺失内容。' : ''}</p></details>}
      {session.recordMode === 'excerpt'
        ? <p className="history-meta">{first.total > 0 ? '来源连接器仍在同步旧版文本摘要。更新并重启连接器，再点击“刷新会话”，即可按消息展示。' : '尚未同步远程会话正文，请确认来源设备连接器在线且已开启摘要同步，或在来源设备查看完整会话。'}</p>
        : (session.recordMode === 'synced' ? range?.sourcePartial : session.partial) && <p className="history-warning">部分记录损坏、尚未写完或超出读取上限，当前展示部分内容。</p>}
      {first.inherited && <InheritedContext id={id} info={first.inherited} />}
      {session.recordMode === 'excerpt' && messages.length > 0
        ? <details className="history-legacy-excerpt"><summary>查看旧版文本摘要</summary><HistoryTranscript session={session} messages={messages} /></details>
        : <HistoryTranscript session={session} messages={messages} />}
      <div className="history-chat-footer"><span>{session.recordMode === 'excerpt' ? (first.total > 0 ? '已显示同步摘要 · 非完整历史' : '暂无同步摘要') : `已显示 ${messages.length} / ${synced?.total ?? first.total} 条${session.recordMode === 'synced' ? '已同步' : ''}记录`}</span>{!synced && detail.hasNextPage && <button className="button secondary" type="button" disabled={detail.isFetchingNextPage} onClick={() => void detail.fetchNextPage()}>加载更多记录</button>}</div>
      <div id="historyLiveOutput" />
    </div></div>
    <HistoryComposer session={session} historyMessages={messages} canEdit={canExecute} syncHistory={syncHistory} />
  </div>;
}

export function HistoryPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const backButton = useRef<HTMLButtonElement>(null);
  const { id: routeId } = useParams();
  const id = routeId && /^[a-f0-9]{64}$/.test(routeId) ? routeId : null;
  const lastSelection = useRef<HTMLButtonElement | null>(null);
  const enabled = hasSessionToken();
  const [filters, setFilters] = useState<HistoryFilters>({ offset: 0, agent: '', query: '', workspace: '' });
  const [draft, setDraft] = useState('');
  useEffect(() => {
    const target = id ? backButton.current : lastSelection.current;
    target?.focus({ preventScroll: true });
  }, [id]);
  const snapshot = useQuery({
    queryKey: ['task-center', 'snapshot'],
    queryFn: ({ signal }) => apiRequest<TaskCenterData>('/api/task-center', { signal }),
    enabled, refetchOnWindowFocus: false
  });
  useTaskCenterUpdates(enabled, snapshot.data?.syncVersion);
  const list = useQuery({
    queryKey: ['history', 'list', filters],
    queryFn: ({ signal }) => apiRequest<HistoryListResponse>(`/api/agent-sessions?${new URLSearchParams({ offset: String(filters.offset), limit: '30', agent: filters.agent, q: filters.query, workspace: filters.workspace })}`, { signal }),
    enabled,
    refetchOnWindowFocus: false
  });
  const identity = useQuery({
    queryKey: ['history', 'identity'],
    queryFn: ({ signal }) => apiRequest<{ permissions: string[] }>('/api/bootstrap', { signal }),
    enabled,
    refetchOnWindowFocus: false
  });
  const data = list.data;
  const changeFilters = (next: Partial<HistoryFilters>) => {
    lastSelection.current = null;
    setFilters(previous => ({ ...previous, ...next, offset: 0 }));
    if (id) void navigate('/history', { replace: true });
  };
  const sourceText = data && `${data.scope === 'all' ? '全部本地工作区' : '仅配置的工作目录'} · ${data.providers.map(provider => `${provider.label}：${sourceLabels[provider.status] || provider.status}${provider.skipped ? `（${provider.skipped} 项未能读取）` : ''}`).join(' · ')}`;
  const workspaceOptions = data?.workspaces || [];
  const filtered = Boolean(filters.agent || filters.workspace || filters.query);
  const query = draft.trim();
  const searching = query !== filters.query;
  const submitLabel = searching ? '提交搜索' : '刷新会话';
  const back = id && <button ref={backButton} className={styles.mobileAction} type="button" aria-label="返回会话列表" onClick={() => {
    if (location.state?.fromHistoryList) void navigate(-1);
    else void navigate('/history', { replace: true });
  }}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
  </button>;
  return <>
    <PageHeading title="会话" description="Agent 历史记录" mobileBack={back} />
    <div className={`history-layout ${styles.layout}`} data-detail={Boolean(id)}>
      <aside className="history-browser" aria-label="历史会话列表">
        <form className="history-filters" onSubmit={event => {
          event.preventDefault();
          if (document.activeElement instanceof HTMLInputElement && window.matchMedia?.('(max-width: 860px)').matches) document.activeElement.blur();
          if (!searching && filters.offset === 0) {
            void list.refetch();
            if (id) void queryClient.invalidateQueries({ queryKey: ['history', 'detail', id] });
          }
          else changeFilters({ query });
        }}>
          <label className="history-search"><span>搜索会话</span><input enterKeyHint="search" value={draft} onChange={event => setDraft(event.target.value)} placeholder="搜索会话…" maxLength={200} /></label>
          <div className="history-selects">
            <label><span>Agent</span><select value={filters.agent} onChange={event => changeFilters({ agent: event.target.value })}><option value="">全部 Agent</option>{data?.providers.map(provider => <option key={provider.id} value={provider.id}>{provider.label}</option>)}</select></label>
            <label><span>工作区</span><select value={filters.workspace} onChange={event => changeFilters({ workspace: event.target.value })}><option value="">全部工作区</option>{workspaceOptions.map(workspace => <option key={workspace.path} value={workspace.path}>{workspace.path === '__unknown__' ? '未知工作区' : workspace.path} ({workspace.count})</option>)}{filters.workspace && !workspaceOptions.some(item => item.path === filters.workspace) && <option value={filters.workspace}>{filters.workspace} (0)</option>}</select></label>
          </div>
          <button className="button secondary" type="submit" aria-label={submitLabel} title={submitLabel}>
            {searching
              ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></svg>
              : <RefreshIcon />}
            <span>{submitLabel}</span>
          </button>
        </form>
        {data?.total === 0 && !list.isError ? <div className={styles.noResults}>
          <ConversationIcon />
          <p role="status">{filtered ? '没有匹配的会话' : '暂无历史会话'}</p>
          {filtered ? <button type="button" className="button secondary" onClick={() => {
            setDraft('');
            changeFilters({ query: '', agent: '', workspace: '' });
          }}>清除筛选</button> : <span>本机或远端设备同步的会话会显示在这里。</span>}
        </div> : <p role={list.isError ? 'alert' : 'status'} aria-live="polite">
          {list.isPending ? '正在读取历史会话，首次索引可能需要一些时间…' : list.isError ? `加载失败：${errorMessage(list.error)}` : `共 ${data?.total} 个会话，按最近更新时间排序`}
        </p>}
        {list.isError && <button className="button secondary" type="button" onClick={() => list.refetch()}>重试</button>}
        <div className="history-list">{data?.sessions.map(session => <button className="history-card" type="button" key={session.id} aria-pressed={session.id === id} onClick={event => {
          if (id === session.id) return;
          lastSelection.current = event.currentTarget;
          void navigate(`/history/${session.id}`, { state: { fromHistoryList: !id } });
        }}>
          <strong>{session.title}</strong><span className="history-meta">{session.agentLabel} · {time(session.updatedAt)}</span>
          <span>{statusLabel(session.status)} · {session.recordMode === 'excerpt' ? (session.messageCount > 0 ? '仅同步摘要' : '正文未同步') : `${session.messageCount} 条记录`}{session.managed ? ' · 已继承上下文' : ''}{session.archived ? ' · 已归档' : ''}{session.partial && session.recordMode !== 'excerpt' ? session.recordMode === 'synced' ? ' · 已同步部分记录' : ' · 部分记录' : ''}</span>
          <span className="history-meta">{directoryName(session.cwd)}{session.branch ? ` · ${session.branch}` : ''}</span>
        </button>)}</div>
        <div className="history-pagination" data-single-page={data && data.offset === 0 && data.total <= data.limit}><button className="button secondary" type="button" disabled={!data || data.offset === 0} aria-label="上一页" onClick={() => setFilters(previous => ({ ...previous, offset: Math.max(0, previous.offset - 30) }))}>←</button>
          <span>{data?.total ? `${data.offset + 1}–${Math.min(data.offset + data.limit, data.total)} / ${data.total}` : '0 / 0'}</span>
          <button className="button secondary" type="button" disabled={!data || data.offset + data.limit >= data.total} aria-label="下一页" onClick={() => setFilters(previous => ({ ...previous, offset: previous.offset + 30 }))}>→</button></div>
        <details className="history-source-details"><summary>数据来源</summary><p className="history-meta">{sourceText}</p></details>
      </aside>
      {id ? <HistoryDetail key={id} id={id} canExecute={identity.data?.permissions.includes('work.execute') === true} />
        : <div className="history-detail" aria-live="polite">
          <div className="history-empty"><ConversationIcon /><h2>从一个会话开始</h2><p>选择历史会话，查看对话与工作过程</p></div>
        </div>}
    </div>
  </>;
}

function ConversationIcon() {
  return <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 18H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-6l-5 3zM8 9h8m-8 4h5" /></svg>;
}
