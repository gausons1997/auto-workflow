import { useIsMutating } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { taskContent } from '../../../shared/taskContent.js';
import type { Session, Task, TaskCenterData } from '../../../shared/taskTypes.js';
import { renderMarkdown } from '../components/historyView.js';
import { SessionRecords } from '../tasks/TaskAuxPage.js';
import { stamp } from '../tasks/taskTimeline.js';
import { HistoryComposer } from './HistoryComposer.js';
import styles from './TaskChat.module.css';

export default function TaskChat({ task, data }: { task: Task; data: TaskCenterData }) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const sessions = new Map(data.sessions.map(session => [session.id, session]));
  const sources = task.sessionIds.toReversed()
    .map(id => sessions.get(id))
    .filter((session): session is Session => Boolean(session && !session.missing))
    .sort((a, b) => stamp(b.updatedAt) - stamp(a.updatedAt));
  // Keep the user's source fixed while the first message is being submitted.
  const [sourceId, setSourceId] = useState(() => sources[0]?.id || '');
  const source = sources.find(item => item.id === sourceId);
  const draftId = `task:${task.id}`;
  const submitting = useIsMutating({ mutationKey: ['history', 'create', draftId] }) > 0;
  const draft: Session = {
    id: draftId, title: task.title, updatedAt: task.updatedAt,
    agent: source?.agent || 'codex', deviceId: source?.deviceId || 'local', cwd: source?.cwd || ''
  };
  const blocked = task.status === 'completed' ? '请先在任务中心重新打开已完成的任务。'
    : task.status === 'running' || data.executions.some(job => job.taskId === task.id && (['queued', 'launching', 'running', 'waiting', 'unknown'].includes(job.status) || job.releaseStatus === 'releasing'))
      ? '任务已有执行，请返回任务中心查看进度或核对结果。'
      : data.handoffs.some(item => item.taskId === task.id && item.mode === 'continue' && ['pending', 'received'].includes(item.status))
        ? '请先在任务中心处理待完成的交接。' : sourceId && !source ? '所选来源已不可用，请重新选择。' : '';
  return <>
    <div className="history-chat-scroll"><div className="history-chat-content">
      <h2 className={styles.title}>{task.title}</h2>
      <section className={styles.context} aria-label="历史上下文">
        <button className={styles.toggle} type="button" aria-expanded={expanded} aria-controls="task-history" onClick={() => setExpanded(!expanded)}>
          <strong>{expanded ? '收起历史上下文' : '查看历史上下文'}</strong>
          <span>{source ? `任务内容 · ${source.title}` : '仅任务内容'}</span>
          <span aria-hidden="true">{expanded ? '⌃' : '⌄'}</span>
        </button>
        {task.sessionIds.length > sources.length && <p className={styles.warning}>部分关联会话无法读取，不会带入本轮。</p>}
        <div id="task-history" hidden={!expanded} className={styles.records}>
          {expanded && <>
            <h3>任务内容 · v{task.contextVersion}</h3>
            <div className="history-markdown" dangerouslySetInnerHTML={{ __html: renderMarkdown(taskContent(task)) }} />
            {(sources.length > 0 || sourceId) && <label>接续来源
              <select disabled={submitting} value={sourceId} onChange={event => setSourceId(event.target.value)}>
                {sourceId && !source && <option disabled value={sourceId}>来源已不可用</option>}
                {sources.map(item => <option key={item.id} value={item.id}>{item.title} · {item.agentLabel || item.agent} · {new Date(item.updatedAt).toLocaleString('zh-CN')}</option>)}
                <option value="">仅任务内容</option>
              </select>
            </label>}
            {source && <SessionRecords key={source.id} session={source} />}
          </>}
        </div>
      </section>
    </div></div>
    <HistoryComposer key={sourceId} session={draft} canEdit
      continuation={{ taskId: task.id, revision: task.revision, sourceSessionId: sourceId, sources, blocked,
        onCreated: id => navigate(`/history/${id}`, { replace: true, state: { fromTask: task.id } }) }} />
  </>;
}
