'use client';
import {useEffect, useState} from 'react';
import type {Memory} from '../server/business/memories';

const errors: Record<string, string> = {
    AUTH_REQUIRED: '登录已过期，请重新登录。',
    ORIGIN_REJECTED: '请求来源校验失败，请从本站重试。',
    NOT_FOUND: '记忆或会话不存在或不可访问。',
    CONVERSATION_INACTIVE: '回收站中的会话不可管理记忆。',
    VERSION_CONFLICT: '记忆已被更新，请刷新后重新编辑。',
    MEMORY_NOT_PENDING: '此记忆已处理，请刷新。',
    MEMORY_LOCKED: '此记忆已锁定，不能自动更新。',
    MEMORY_LIMIT: '此会话已达 200 条记忆，请先删除不再需要的记忆。',
    VALIDATION_ERROR: '请检查必填项与字段长度。',
    INPUT_TOO_LARGE: '内容过长，请缩短后重试。',
    INTERNAL_ERROR: '记忆服务暂不可用，请稍后重试。'
};

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch('/api/v1/memories' + path, {
        method,
        headers: {'Content-Type': 'application/json', 'X-ChatReply': '1'},
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(errors[result.error] || '请求失败，请稍后重试。');
    return result.data;
}

// A keyed child discards stale editing state when the parent selects another conversation.
export default function MemoriesPanel({conversationId}: { conversationId: string }) {
    return <ConversationMemories key={conversationId} conversationId={conversationId}/>;
}

function ConversationMemories({conversationId}: { conversationId: string }) {
    const [items, setItems] = useState<Memory[]>([]), [editing, setEditing] = useState<Memory | null>(null);
    const [category, setCategory] = useState('其他'), [content, setContent] = useState(''), [sourceText, setSourceText] = useState('');
    const [factKind, setFactKind] = useState<'explicit' | 'inferred'>('explicit'), [important, setImportant] = useState(false), [locked, setLocked] = useState(false);
    const [busy, setBusy] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
    useEffect(() => {
        let active = true;
        api<Memory[]>('?conversationId=' + encodeURIComponent(conversationId)).then(data => {
            if (active) setItems(data);
        }).catch(e => {
            if (active) setError(e instanceof Error ? e.message : '读取失败');
        }).finally(() => {
            if (active) setBusy(false);
        });
        return () => {
            active = false;
        };
    }, [conversationId]);

    function reset() {
        setEditing(null);
        setCategory('其他');
        setContent('');
        setSourceText('');
        setFactKind('explicit');
        setImportant(false);
        setLocked(false);
    }

    function edit(memory: Memory) {
        setEditing(memory);
        setCategory(memory.category);
        setContent(memory.content);
        setSourceText(memory.sourceText);
        setFactKind(memory.factKind);
        setImportant(memory.important);
        setLocked(memory.locked);
        setNotice('');
    }

    async function act(operation: () => Promise<unknown>, message: string) {
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await operation();
            reset();
            setItems(await api<Memory[]>('?conversationId=' + encodeURIComponent(conversationId)));
            setNotice(message);
        } catch (e) {
            setError(e instanceof Error ? e.message : '操作失败，请重试。');
        } finally {
            setBusy(false);
        }
    }

    const mutate = (memory: Memory, changes: Record<string, unknown>) => api<Memory>('/' + encodeURIComponent(memory.id), 'PATCH', {
        action: 'update',
        version: memory.version, ...changes
    });
    return <section className="management-panel" aria-label="会话记忆">
        <h2>会话记忆</h2>
        <p className="muted">手动记忆；推断需确认后才参与检索。AI
            自动提取尚未实现。锁定防止自动更新，仍可手动编辑和删除。</p>
        {error && <p className="error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
        <fieldset disabled={busy}>
            <button type="button" onClick={() => void act(async () => {
            }, '已刷新，编辑内容已重置。')}>刷新
            </button>
            <form onSubmit={event => {
                event.preventDefault();
                const value = {category, content, sourceText, factKind, important, locked};
                void act(() => editing ? mutate(editing, value) : api('', 'POST', {conversationId, ...value}), '已保存记忆。');
            }}>
                <h3>{editing ? '编辑记忆' : '新增记忆'}</h3>
                <label>分类（可自定义）<input value={category} maxLength={80} required
                                            onChange={event => setCategory(event.target.value)}/></label>
                <label>内容<textarea value={content} maxLength={2000} required
                                     onChange={event => setContent(event.target.value)}/></label>
                <label>来源原文<textarea value={sourceText} maxLength={4000}
                                         onChange={event => setSourceText(event.target.value)}/></label>
                <label>事实类型<select value={factKind}
                                       onChange={event => setFactKind(event.target.value as 'explicit' | 'inferred')}>
                    <option value="explicit">明确陈述</option>
                    <option value="inferred">推断（需确认）</option>
                </select></label>
                <label><input type="checkbox" checked={important}
                              onChange={event => setImportant(event.target.checked)}/>重要</label>
                <label><input type="checkbox" checked={locked} onChange={event => setLocked(event.target.checked)}/>锁定</label>
                <button type="submit">{editing ? '保存修改' : '新增记忆'}</button>
                {editing && <button type="button" onClick={reset}>取消编辑</button>}
            </form>
            <p>{busy ? '正在处理…' : `${items.length} / 200 条记忆`}</p>
            {!busy && !items.length && <p>暂无记忆</p>}
            {items.map(memory => <article className="candidate" key={memory.id}>
                <strong>{memory.category}</strong><p
                style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{memory.content}</p>
                <p>{memory.factKind === 'explicit' ? '明确陈述' : '推断'} · {memory.confirmation === 'confirmed' ? '已确认' : '待确认'} ·
                    版本 {memory.version}{memory.important ? ' · 重要' : ''}{memory.locked ? ' · 已锁定' : ''}{memory.status === 'stale' ? ' · 已失效' : memory.status === 'conflicted' ? ' · 存在冲突' : ''}</p>
                {memory.sourceText && <details>
                    <summary>来源原文</summary>
                    <p style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{memory.sourceText}</p></details>}
                <button type="button" onClick={() => edit(memory)}>编辑</button>
                {memory.status === 'pending' && <button type="button"
                                                        onClick={() => void act(() => api('/' + encodeURIComponent(memory.id), 'PATCH', {
                                                            action: 'confirm',
                                                            version: memory.version
                                                        }), '已确认记忆。')}>确认</button>}
                <label><input type="checkbox" checked={memory.important}
                              onChange={event => void act(() => mutate(memory, {important: event.target.checked}), '已更新重要标记。')}/>重要</label>
                <label><input type="checkbox" checked={memory.locked}
                              onChange={event => void act(() => mutate(memory, {locked: event.target.checked}), '已更新锁定状态。')}/>锁定</label>
                <button type="button" onClick={() => {
                    if (window.confirm('确定删除此记忆？')) void act(() => api('/' + encodeURIComponent(memory.id), 'DELETE', {version: memory.version}), '已删除记忆。');
                }}>删除
                </button>
            </article>)}
        </fieldset>
    </section>;
}
