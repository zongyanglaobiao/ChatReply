'use client';
import {useEffect, useState} from 'react';
import type {MaterialDetail, MaterialSender, MaterialSummary} from '../server/business/materials';

const errors: Record<string, string> = {
    AUTH_REQUIRED: '登录已过期，请重新登录。',
    ORIGIN_REJECTED: '请求来源校验失败，请从本站重试。',
    NOT_FOUND: '来源或会话不存在或不可访问。',
    SOURCE_DELETED: '来源已删除，不能继续导入。',
    CONVERSATION_INACTIVE: '只有进行中的会话可以导入。',
    UNKNOWN_SENDER: '请指定发送者，或明确接受未知发送者。',
    IMPORT_CONFLICT: '此来源已按其他映射导入此会话，不能再次导入。',
    VALIDATION_ERROR: '请检查名称、文本长度和发送者映射。',
    INPUT_TOO_LARGE: '文本过长，最多支持 100,000 字符。',
    INTERNAL_ERROR: '素材服务暂不可用，请稍后重试。'
};

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch('/api/v1/materials' + path, {
        method,
        headers: {'Content-Type': 'application/json', 'X-ChatReply': '1'},
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(errors[result.error] || '请求失败，请稍后重试。');
    return result.data;
}

type Page = { items: MaterialSummary[]; nextCursor: string | null };

// Mount from the workspace when its material feature integration is ready.
export default function MaterialsPanel({conversationId}: { conversationId: string }) {
    return <ConversationMaterials key={conversationId} conversationId={conversationId}/>;
}

function ConversationMaterials({conversationId}: { conversationId: string }) {
    const [items, setItems] = useState<MaterialSummary[]>([]), [cursor, setCursor] = useState<string | null>(null);
    const [material, setMaterial] = useState<MaterialDetail | null>(null), [mapping, setMapping] = useState<Record<string, MaterialSender>>({});
    const [name, setName] = useState(''), [text, setText] = useState(''), [format, setFormat] = useState<'txt' | 'md'>('txt');
    const [confirmed, setConfirmed] = useState(false), [acceptUnknown, setAcceptUnknown] = useState(false), [page, setPage] = useState(0);
    const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    useEffect(() => {
        let live = true;
        api<Page>('').then(data => {
            if (live) {
                setItems(data.items);
                setCursor(data.nextCursor);
            }
        }).catch(e => {
            if (live) setError(e.message);
        }).finally(() => {
            if (live) setLoading(false);
        });
        return () => {
            live = false;
        };
    }, []);

    async function act(operation: () => Promise<void>) {
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await operation();
        } catch (e) {
            setError(e instanceof Error ? e.message : '请求失败');
        } finally {
            setBusy(false);
        }
    }

    async function refresh() {
        const data = await api<Page>('');
        setItems(data.items);
        setCursor(data.nextCursor);
    }

    function select(detail: MaterialDetail) {
        setMaterial(detail);
        setMapping(Object.fromEntries(detail.lines.map(line => [line.originalSender, line.sender])));
        setConfirmed(false);
        setAcceptUnknown(false);
        setPage(0);
        setDeleteId(null);
    }

    function mapAll(sender: MaterialSender) {
        if (material) setMapping(Object.fromEntries(material.lines.map(line => [line.originalSender, sender])));
        setConfirmed(false);
    }

    const unknown = material?.lines.filter(line => mapping[line.originalSender] === 'unknown').length ?? 0;
    const totalPages = Math.ceil((material?.lines.length ?? 0) / 50);
    return <section aria-label="素材与聊天导入" aria-busy={busy || loading}
                    style={{padding: 16, minWidth: 0, overflowWrap: 'anywhere'}}>
        <h2>素材与聊天导入</h2>
        <p>当前仅支持本地粘贴 TXT / MD 文本，最多 100,000 字符。这是部分素材功能，不包含 PDF、图片、文件上传或链接解析。文本仅作纯文本保存，不调用
            AI。</p>
        {error && <p role="alert" className="error">{error}</p>}{notice && <p role="status">{notice}</p>}
        {loading && <p role="status">正在加载素材…</p>}
        <fieldset disabled={busy || loading} style={{border: 0, padding: 0, minWidth: 0}}>
            <form onSubmit={e => {
                e.preventDefault();
                void act(async () => {
                    const detail = await api<MaterialDetail & { reused: boolean }>('', 'POST', {name, format, text});
                    select(detail);
                    await refresh();
                    setText('');
                    setNotice(detail.reused ? '已复用本人相同内容的来源，请预览后确认导入。' : '来源已保存，尚未导入消息。');
                });
            }}>
                <label>来源名称<input required maxLength={160} value={name}
                                      onChange={e => setName(e.target.value)}/></label>
                <label>文本格式<select value={format} onChange={e => setFormat(e.target.value as 'txt' | 'md')}>
                    <option value="txt">TXT</option>
                    <option value="md">Markdown（纯文本）</option>
                </select></label>
                <label>粘贴文本<textarea required maxLength={100000} rows={8} value={text}
                                         onChange={e => setText(e.target.value)}
                                         style={{maxWidth: '100%', boxSizing: 'border-box'}}/></label>
                <p>{text.length.toLocaleString()} / 100,000 字符</p>
                <button type="submit" disabled={!text.trim() || !name.trim()}>保存并预览</button>
            </form>
            <h3>我的来源</h3>
            <button type="button" onClick={() => void act(refresh)}>刷新来源</button>
            {items.length === 0 && <p>暂无来源。</p>}
            <ul>{items.map(item => <li key={item.id}>
                <button type="button"
                        onClick={() => void act(async () => select(await api<MaterialDetail>('/' + encodeURIComponent(item.id))))}>{item.name} · {item.format.toUpperCase()} · {item.characterCount.toLocaleString()} 字符
                </button>
                <button type="button" onClick={() => setDeleteId(item.id)}>删除来源</button>
                {deleteId === item.id && <span>删除将清除来源文本，已导入消息会保留。
     <button type="button" onClick={() => void act(async () => {
         await api('/' + encodeURIComponent(item.id), 'DELETE');
         if (material?.id === item.id) {
             setMaterial(null);
             setConfirmed(false);
         }
         setDeleteId(null);
         await refresh();
         setNotice('来源已删除，已导入消息保留。');
     })}>确认删除来源</button>
     <button type="button" onClick={() => setDeleteId(null)}>取消</button>
    </span>}
            </li>)}</ul>
            {cursor && <button type="button" onClick={() => void act(async () => {
                const data = await api<Page>('?after=' + encodeURIComponent(cursor));
                setItems(current => [...current, ...data.items]);
                setCursor(data.nextCursor);
            })}>更多来源</button>}
            {material && material.status === 'deleted' && <p>此来源已删除，不能导入。</p>}
            {material?.status === 'ready' && <>
                <h3>{material.name} · 导入预览</h3>
                <p>{material.lines.length} 条非空记录 · {unknown} 条未知发送者 · 目标会话：{conversationId}</p>
                <p>同名发送者的映射会同时更新。时间可为空；无法确定时区的时间保留原文。原始文本不会作为 HTML 执行。</p>
                <button type="button" onClick={() => mapAll('self')}>全部设为自己</button>
                <button type="button" onClick={() => mapAll('counterpart')}>全部设为对方</button>
                {material.lines.slice(page * 50, (page + 1) * 50).map(line => <article key={line.rowIndex} style={{
                    borderTop: '1px solid #dce5df',
                    padding: '12px 0'
                }}>
                    <p>原始第 {line.rowIndex + 1} 行 · 发送者：{line.originalSender || '未识别'} ·
                        时间：{line.originalTime || '无时间'}</p>
                    <label>发送者映射<select value={mapping[line.originalSender]} onChange={e => {
                        setMapping(current => ({...current, [line.originalSender]: e.target.value as MaterialSender}));
                        setConfirmed(false);
                    }}>
                        <option value="unknown">未知</option>
                        <option value="self">自己</option>
                        <option value="counterpart">对方</option>
                    </select></label>
                    <p style={{whiteSpace: 'pre-wrap'}}>{line.content}</p>
                    <details>
                        <summary>原始内容</summary>
                        <pre style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{line.originalContent}</pre>
                    </details>
                </article>)}
                {totalPages > 1 && <p>
                    <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>上一页</button>
                    {page + 1} / {totalPages}
                    <button type="button" disabled={page + 1 >= totalPages} onClick={() => setPage(page + 1)}>下一页
                    </button>
                </p>}
                <details>
                    <summary>解析 JSON 预览（当前页）</summary>
                    <pre style={{
                        whiteSpace: 'pre-wrap',
                        overflowWrap: 'anywhere'
                    }}>{JSON.stringify(material.lines.slice(page * 50, (page + 1) * 50).map(line => ({
                        ...line,
                        sender: mapping[line.originalSender]
                    })), null, 2)}</pre>
                </details>
                {unknown > 0 && <label><input type="checkbox" checked={acceptUnknown} onChange={e => {
                    setAcceptUnknown(e.target.checked);
                    setConfirmed(false);
                }}/>明确接受 {unknown} 条未知发送者记录</label>}
                <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>我已检查全部预览和映射，确认导入当前会话</label>
                <button type="button" disabled={!conversationId || !confirmed || (unknown > 0 && !acceptUnknown)}
                        onClick={() => void act(async () => {
                            const result = await api<{
                                messageCount: number;
                                reused: boolean
                            }>('/' + encodeURIComponent(material.id), 'POST', {
                                conversationId,
                                confirmed: true,
                                senderMapping: mapping,
                                acceptUnknown
                            });
                            setConfirmed(false);
                            setNotice(result.reused ? '此前已导入，本次未新增消息。' : `已导入 ${result.messageCount} 条消息。`);
                        })}>确认导入聊天记录
                </button>
            </>}
        </fieldset>
    </section>;
}
