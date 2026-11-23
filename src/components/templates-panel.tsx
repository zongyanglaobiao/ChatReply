'use client';
import {useEffect, useState} from 'react';
import type {TemplateDetail, TemplateFeature, TemplateSummary} from '../server/business/templates';

type Listing = { items: TemplateSummary[]; systemTemplates: TemplateSummary[]; nextCursor: string | null };
const errors: Record<string, string> = {
    AUTH_REQUIRED: '登录已过期，请重新登录。',
    ORIGIN_REJECTED: '请求来源校验失败。',
    NOT_FOUND: '模板已删除或不可访问。',
    READ_ONLY: '系统模板只读，请先复制。',
    REVISION_CONFLICT: '模板已更新，请刷新后重新编辑。',
    UNKNOWN_VARIABLE: '正文包含不支持的变量。',
    INVALID_PLACEHOLDER: '占位符必须使用单层花括号。',
    VALIDATION_ERROR: '请检查名称、正文及预览变量。',
    INPUT_TOO_LARGE: '内容过长，请缩短后重试。',
    INTERNAL_ERROR: '模板服务暂不可用。'
};

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch('/api/v1/templates' + path, {
        method,
        headers: {'Content-Type': 'application/json', 'X-ChatReply': '1'},
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(errors[result.error] || '请求失败，请稍后重试。');
    return result.data;
}

export default function TemplatesPanel() {
    const [listing, setListing] = useState<Listing>({
        items: [],
        systemTemplates: [],
        nextCursor: null
    }), [selected, setSelected] = useState<TemplateDetail | null>(null);
    const [feature, setFeature] = useState<TemplateFeature>('reply'), [name, setName] = useState(''), [body, setBody] = useState('');
    const [variables, setVariables] = useState('{}'), [preview, setPreview] = useState<string | null>(null), [copyName, setCopyName] = useState('');
    const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
    useEffect(() => {
        let live = true;
        api<Listing>('').then(data => {
            if (live) setListing(data);
        }).catch(e => {
            if (live) setError(e.message);
        }).finally(() => {
            if (live) setLoading(false);
        });
        return () => {
            live = false;
        };
    }, []);

    function select(detail: TemplateDetail | null) {
        setSelected(detail);
        setFeature(detail?.feature ?? 'reply');
        setName(detail?.name ?? '');
        setBody(detail?.body ?? '');
        setCopyName(detail ? detail.name.slice(0, 75) + ' 副本' : '');
        setPreview(null);
        setVariables('{}');
    }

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

    async function saved(detail: TemplateDetail) {
        select(detail);
        const data = await api<Listing>('');
        setListing({...data, items: data.items.some(t => t.id === detail.id) ? data.items : [detail, ...data.items]});
    }

    const readOnly = selected?.scope === 'system' || selected?.deletedAt != null;
    const path = selected ? '/' + encodeURIComponent(selected.id) : '';
    return <section aria-label="模板管理" aria-busy={busy || loading}
                    style={{padding: 16, minWidth: 0, overflowWrap: 'anywhere'}}>
        <h2>Prompt 模板</h2>
        {error && <p role="alert" className="error">{error}</p>}{notice && <p role="status">{notice}</p>}
        {loading && <p role="status">正在加载模板…</p>}
        <fieldset disabled={busy || loading} style={{border: 0, padding: 0, minWidth: 0}}>
            <label>选择模板<select value={selected?.id ?? ''} onChange={e => {
                const id = e.target.value;
                if (!id) select(null); else void act(async () => select(await api<TemplateDetail>('/' + encodeURIComponent(id))));
            }}>
                <option value="">新建模板</option>
                <optgroup label="系统默认（只读）">{listing.systemTemplates.map(t => <option key={t.id}
                                                                                           value={t.id}>{t.name}</option>)}</optgroup>
                <optgroup label="个人模板">{listing.items.map(t => <option key={t.id}
                                                                           value={t.id}>{t.feature === 'chat' ? '聊天' : '回复'} · {t.name}</option>)}</optgroup>
            </select></label>
            {listing.nextCursor && <button onClick={() => void act(async () => {
                const more = await api<Listing>('?after=' + encodeURIComponent(listing.nextCursor!));
                setListing({
                    ...more,
                    items: [...listing.items, ...more.items.filter(t => !listing.items.some(old => old.id === t.id))]
                });
            })}>加载更多</button>}
            <button onClick={() => select(null)}>新建模板</button>
            <button onClick={() => void act(async () => {
                const data = await api<Listing>('');
                if (selected) {
                    const current = await api<TemplateDetail>(path);
                    select(current);
                    if (current.scope === 'user' && !data.items.some(t => t.id === current.id)) data.items.unshift(current);
                }
                setListing(data);
            })}>刷新
            </button>
            {selected &&
                <p>版本 {selected.currentVersion}{selected.scope === 'system' ? ' · 系统只读' : ''}{selected.deletedAt !== null ? ' · 已删除（保留历史）' : ''}</p>}
            <form onSubmit={e => {
                e.preventDefault();
                void act(async () => {
                    const detail = await api<TemplateDetail>(path, selected ? 'PATCH' : 'POST', selected ? {
                        revision: selected.revision,
                        name,
                        body
                    } : {feature, name, body});
                    await saved(detail);
                    setNotice('模板已保存。');
                });
            }}>
                <label>用途<select value={feature} disabled={!!selected}
                                   onChange={e => setFeature(e.target.value as TemplateFeature)}>
                    <option value="chat">聊天</option>
                    <option value="reply">智能回复</option>
                </select></label>
                <label>名称<input required maxLength={80} readOnly={readOnly} value={name}
                                  onChange={e => setName(e.target.value)}/></label>
                <label>正文<textarea required maxLength={16000} readOnly={readOnly} rows={8} value={body}
                                     onChange={e => {
                                         setBody(e.target.value);
                                         setPreview(null);
                                     }}/></label>
                {!readOnly && <button type="submit">{selected ? '保存新版本' : '创建模板'}</button>}
            </form>
            <h3>插值预览</h3>
            <label>变量值（JSON 对象）<textarea value={variables} maxLength={50000} onChange={e => {
                setVariables(e.target.value);
                setPreview(null);
            }} spellCheck={false}/></label>
            <button disabled={selected?.deletedAt != null || !body.trim()} onClick={() => void act(async () => {
                setPreview(null);
                let values: unknown;
                try {
                    values = JSON.parse(variables);
                } catch {
                    throw new Error('预览变量必须是有效 JSON 对象。');
                }
                const result = await api<{ rendered: string }>(path, 'POST', {
                    action: 'preview',
                    body,
                    variables: values
                });
                setPreview(result.rendered);
            })}>预览
            </button>
            {preview !== null && <>
                <pre aria-label="模板预览" style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{preview}</pre>
                <button onClick={() => void act(async () => {
                    await navigator.clipboard.writeText(preview);
                    setNotice('预览已复制。');
                })}>复制预览
                </button>
            </>}
            {selected && <>
                {selected.deletedAt === null && <form onSubmit={e => {
                    e.preventDefault();
                    void act(async () => {
                        await saved(await api<TemplateDetail>(path, 'POST', {action: 'copy', name: copyName}));
                        setNotice('已复制已保存的模板。');
                    });
                }}>
                    <label>副本名称<input required maxLength={80} value={copyName}
                                          onChange={e => setCopyName(e.target.value)}/></label>
                    <button type="submit">复制已保存模板</button>
                </form>}
                {selected.scope === 'user' && selected.deletedAt === null && <button onClick={() => {
                    if (window.confirm('删除此模板？历史版本将保留。')) void act(async () => {
                        await api(path, 'DELETE', {revision: selected.revision});
                        select(null);
                        setListing(await api<Listing>(''));
                        setNotice('模板已删除，历史版本已保留。');
                    });
                }}>删除模板</button>}
                <h3>历史版本</h3>
                {selected.versions.map(v => <details key={v.version}>
                    <summary>版本 {v.version} · {v.name}</summary>
                    <pre style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{v.body}</pre>
                </details>)}
                {selected.nextVersionCursor && <button onClick={() => void act(async () => {
                    const more = await api<TemplateDetail>(path + '?beforeVersion=' + selected.nextVersionCursor);
                    setSelected({
                        ...selected,
                        versions: [...selected.versions, ...more.versions],
                        nextVersionCursor: more.nextVersionCursor
                    });
                })}>更早版本</button>}
            </>}
        </fieldset>
    </section>;
}
