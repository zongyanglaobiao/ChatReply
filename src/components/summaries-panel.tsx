'use client';
import {useEffect, useState} from 'react';
import type {Summary, SummaryMessage} from '../server/business/summaries';

const errors: Record<string, string> = {
    AUTH_REQUIRED: '登录已过期，请重新登录。',
    ORIGIN_REJECTED: '请求来源校验失败，请从本站重试。',
    NOT_FOUND: '摘要、来源消息或会话不存在或不可访问。',
    CONVERSATION_INACTIVE: '回收站中的会话不可管理摘要。',
    VERSION_CONFLICT: '摘要已被更新，请刷新后重试。',
    SOURCE_CHANGED: '来源消息已编辑或删除，请重新选择范围并创建草稿。',
    SUMMARY_NOT_DRAFT: '此摘要已处理，请刷新。',
    SUMMARY_OVERLAP: '范围只覆盖了已有摘要的一部分，请扩展范围以完整覆盖该摘要。',
    INVALID_RANGE: '结束消息必须位于开始消息之后或与其相同。',
    SUMMARY_RANGE_LIMIT: '一次最多选择 200 条消息。',
    SUMMARY_LIMIT: '此会话已达 200 条摘要记录上限。',
    VALIDATION_ERROR: '请检查消息范围和摘要内容。',
    INPUT_TOO_LARGE: '内容过长，请缩短后重试。',
    INTERNAL_ERROR: '摘要服务暂不可用，请稍后重试。'
};
const statuses: Record<Summary['status'], string> = {
    draft: '待确认',
    active: '有效',
    superseded: '已替代',
    invalid: '来源已变更，已失效'
};

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch('/api/v1/summaries' + path, {
        method,
        headers: {'Content-Type': 'application/json', 'X-ChatReply': '1'},
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(errors[result.error] || '请求失败，请稍后重试。');
    return result.data;
}

export default function SummariesPanel({conversationId}: { conversationId: string }) {
    return <ConversationSummaries key={conversationId} conversationId={conversationId}/>;
}

function ConversationSummaries({conversationId}: { conversationId: string }) {
    const [items, setItems] = useState<Summary[]>([]), [messages, setMessages] = useState<SummaryMessage[]>([]), [preview, setPreview] = useState<Summary | null>(null);
    const [start, setStart] = useState(''), [end, setEnd] = useState(''), [content, setContent] = useState('');
    const [busy, setBusy] = useState(true), [more, setMore] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
    const query = '?conversationId=' + encodeURIComponent(conversationId);
    useEffect(() => {
        let active = true;
        Promise.all([api<Summary[]>(query), api<SummaryMessage[]>(query + '&view=messages')]).then(([summaries, sources]) => {
            if (active) {
                setItems(summaries);
                setMessages(sources);
                setMore(sources.length === 100);
            }
        }).catch(e => {
            if (active) setError(e instanceof Error ? e.message : '读取失败');
        }).finally(() => {
            if (active) setBusy(false);
        });
        return () => {
            active = false;
        };
    }, [query]);

    async function act(operation: () => Promise<void>) {
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await operation();
        } catch (e) {
            setError(e instanceof Error ? e.message : '操作失败，请重试。');
        } finally {
            setBusy(false);
        }
    }

    async function refresh() {
        const [summaries, sources] = await Promise.all([api<Summary[]>(query), api<SummaryMessage[]>(query + '&view=messages')]);
        setItems(summaries);
        setMessages(sources);
        setMore(sources.length === 100);
        setStart('');
        setEnd('');
        setPreview(null);
    }

    const first = messages.findIndex(m => m.id === start), last = messages.findIndex(m => m.id === end);
    const selected = first >= 0 && last >= first ? messages.slice(first, last + 1) : [];
    const overlapping = preview ? items.filter(item => item.status === 'active' && item.sourceIds.some(id => preview.sourceIds.includes(id))) : [];
    const partial = overlapping.some(item => !item.sourceIds.every(id => preview?.sourceIds.includes(id)));
    return <section className="management-panel" aria-label="会话摘要">
        <h2>会话摘要</h2>
        <p className="muted">手动摘要确认后生效，原消息保留。AI 自动压缩尚未实现。</p>
        {error && <p className="error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
        <fieldset disabled={busy}>
            <button type="button" onClick={() => void act(refresh)}>刷新</button>
            <form onSubmit={event => {
                event.preventDefault();
                void act(async () => {
                    const draft = await api<Summary>('', 'POST', {
                        conversationId,
                        startMessageId: start,
                        endMessageId: end,
                        content
                    });
                    setPreview(draft);
                    setItems(await api<Summary[]>(query));
                    setNotice('草稿已保存，请预览后确认。');
                });
            }}>
                <h3>新增摘要草稿</h3>
                <label>开始消息<select required value={start} onChange={event => {
                    setStart(event.target.value);
                    setPreview(null);
                }}>
                    <option value="">选择消息</option>
                    {messages.map(m => <option key={m.id}
                                               value={m.id}>#{m.seq} · {m.role} · {m.content.slice(0, 80)}</option>)}
                </select></label>
                <label>结束消息<select required value={end} onChange={event => {
                    setEnd(event.target.value);
                    setPreview(null);
                }}>
                    <option value="">选择消息</option>
                    {messages.map(m => <option key={m.id}
                                               value={m.id}>#{m.seq} · {m.role} · {m.content.slice(0, 80)}</option>)}
                </select></label>
                {more && <button type="button" onClick={() => void act(async () => {
                    const page = await api<SummaryMessage[]>(query + '&view=messages&after=' + messages[messages.length - 1].seq);
                    setMessages(previous => [...previous, ...page]);
                    setMore(page.length === 100);
                })}>加载更多消息</button>}
                {!messages.length && !busy && <p>暂无可选择的消息。</p>}
                <p>已选择 {selected.length} 条消息（每次最多 200 条）。</p>
                {selected.length > 0 && <details>
                    <summary>查看所选原文</summary>
                    {selected.map(m => <p key={m.id} style={{
                        whiteSpace: 'pre-wrap',
                        overflowWrap: 'anywhere'
                    }}>#{m.seq} · {m.role}：{m.content}</p>)}</details>}
                <label>摘要内容<textarea required maxLength={6000} value={content} onChange={event => {
                    setContent(event.target.value);
                    setPreview(null);
                }}/></label>
                <button type="submit"
                        disabled={!selected.length || selected.length > 200 || !content.trim()}>保存并预览草稿
                </button>
            </form>
            {preview && <article className="candidate" aria-label="摘要预览">
                <h3>摘要预览</h3><p style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{preview.content}</p>
                <p>{statuses[preview.status]} · 覆盖 {preview.sourceIds.length} 条消息</p>
                <details>
                    <summary>来源消息 ID</summary>
                    <p style={{overflowWrap: 'anywhere'}}>{preview.sourceIds.join('、')}</p></details>
                {overlapping.length > 0 && <p>确认将替代 {overlapping.length} 条完整覆盖的有效摘要。</p>}
                {partial && <p role="alert">范围仅部分覆盖已有摘要，请扩大范围后创建新草稿。</p>}
                {preview.status === 'draft' &&
                    <button type="button" disabled={partial} onClick={() => void act(async () => {
                        const confirmed = await api<Summary>('/' + encodeURIComponent(preview.id), 'PATCH', {
                            action: 'confirm',
                            version: preview.version
                        });
                        setPreview(confirmed);
                        setItems(await api<Summary[]>(query));
                        setNotice('摘要已确认，原消息仍保留。');
                    })}>确认生效</button>}
                <button type="button" onClick={() => setPreview(null)}>关闭预览</button>
            </article>}
            <h3>摘要记录</h3><p>{busy ? '正在处理…' : `${items.length} 条摘要`}</p>
            {!busy && !items.length && <p>暂无摘要</p>}
            {items.map(item => <article className="candidate" key={item.id}>
                <p style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{item.content}</p>
                <p>{statuses[item.status]} · {item.sourceIds.length} 条来源 · 版本 {item.version}</p>
                <button type="button" onClick={() => void act(async () => {
                    setPreview(await api<Summary>('/' + encodeURIComponent(item.id)));
                    setItems(await api<Summary[]>(query));
                })}>预览
                </button>
            </article>)}
        </fieldset>
    </section>;
}
