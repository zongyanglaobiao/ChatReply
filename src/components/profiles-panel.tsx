'use client';
import {useEffect, useState} from 'react';
import type {ProfileDimension} from '../server/business/profiles';

type Summary = { id: string; kind: 'self' | 'object'; name: string; revision: number; currentVersion: number };
type Draft = { id: string; status: string; baseVersion: number; dimensions: ProfileDimension[] };
type Detail = Summary & {
    dimensions: ProfileDimension[];
    drafts: Draft[];
    conversationIds: string[];
    versions: { version: number; dimensions: ProfileDimension[] }[];
    nextVersionCursor: number | null
};
const errors: Record<string, string> = {
    AUTH_REQUIRED: '登录已过期，请重新登录。',
    ORIGIN_REJECTED: '请求来源校验失败，请从本站重试。',
    SELF_EXISTS: '已存在我的画像，请在列表中选择。',
    REVISION_CONFLICT: '画像已被更新，请刷新后重新编辑。',
    DRAFT_NOT_PENDING: '草稿已处理或过期，请刷新。',
    LINK_CONFLICT: '此会话已有对象画像，请先解除原关联。',
    NOT_FOUND: '画像、会话或证据不存在或不可访问。',
    CONVERSATION_INACTIVE: '回收站中的会话不能关联画像。',
    VALIDATION_ERROR: '请检查维度键是否唯一、字段长度及证据 ID。',
    INPUT_TOO_LARGE: '内容过长，请减少维度或证据。',
    DRAFT_LIMIT: '待确认草稿已达 10 条，请先确认或拒绝。',
    INTERNAL_ERROR: '画像服务暂不可用，请稍后重试。',
    OBJECT_REQUIRED: '只有对象画像可以关联会话。'
};

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch('/api/v1/profiles' + path, {
        method,
        headers: {'Content-Type': 'application/json', 'X-ChatReply': '1'},
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(errors[result.error] || '请求失败，请稍后重试。');
    return result.data;
}

export default function ProfilesPanel({conversationId}: { conversationId?: string }) {
    const [items, setItems] = useState<Summary[]>([]), [cursor, setCursor] = useState<string | null>(null), [profile, setProfile] = useState<Detail | null>(null);
    const [dimensions, setDimensions] = useState<ProfileDimension[]>([]), [name, setName] = useState(''), [kind, setKind] = useState<'self' | 'object'>('object');
    const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
    useEffect(() => {
        let live = true;
        api<{ items: Summary[]; nextCursor: string | null }>('').then(data => {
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

    function select(detail: Detail) {
        setProfile(detail);
        setDimensions(detail.dimensions);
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

    async function refreshList() {
        const data = await api<{ items: Summary[]; nextCursor: string | null }>('');
        setItems(data.items);
        setCursor(data.nextCursor);
    }

    async function mutate(body: Record<string, unknown>) {
        if (!profile) return;
        const detail = await api<Detail>('/' + encodeURIComponent(profile.id), 'PATCH', {
            ...body,
            revision: profile.revision
        });
        select(detail);
        setItems(items => items.map(item => item.id === detail.id ? detail : item));
    }

    function edit(index: number, patch: Partial<ProfileDimension>) {
        setDimensions(items => items.map((item, i) => i === index ? {...item, ...patch} : item));
    }

    return <section aria-label="画像管理" aria-busy={busy || loading}
                    style={{padding: 16, minWidth: 0, overflowWrap: 'anywhere'}}>
        <h2>画像管理</h2>
        {error && <p role="alert" className="error">{error}</p>}{notice && <p role="status">{notice}</p>}
        {loading && <p role="status">正在加载画像…</p>}
        <fieldset disabled={busy || loading} style={{border: 0, padding: 0, minWidth: 0}}>
            <label>选择画像<select value={profile?.id || ''} onChange={e => {
                const id = e.target.value;
                if (id) void act(async () => select(await api<Detail>('/' + encodeURIComponent(id))));
            }}>
                <option value="">请选择</option>
                {items.map(p => <option key={p.id}
                                        value={p.id}>{p.kind === 'self' ? '我的' : '对象'} · {p.name}</option>)}
            </select></label>
            {cursor && <button onClick={() => void act(async () => {
                const data = await api<{
                    items: Summary[];
                    nextCursor: string | null
                }>('?after=' + encodeURIComponent(cursor));
                setItems([...items, ...data.items]);
                setCursor(data.nextCursor);
            })}>加载更多画像</button>}
            <button onClick={() => void act(async () => {
                await refreshList();
                if (profile) select(await api<Detail>('/' + encodeURIComponent(profile.id)));
            })}>刷新
            </button>
            <form onSubmit={e => {
                e.preventDefault();
                void act(async () => {
                    const detail = await api<Detail>('', 'POST', {kind, name});
                    await refreshList();
                    setItems(items => items.some(p => p.id === detail.id) ? items : [detail, ...items]);
                    select(detail);
                    setName('');
                });
            }}>
                <label>类型<select value={kind} onChange={e => setKind(e.target.value as 'self' | 'object')}>
                    <option value="self">我的画像</option>
                    <option value="object">对象画像</option>
                </select></label>
                <label>画像名称<input required maxLength={80} value={name}
                                      onChange={e => setName(e.target.value)}/></label>
                <button type="submit">创建画像</button>
            </form>
            {profile && <>
                <h3>{profile.name} · 版本 {profile.currentVersion}</h3>
                <form onSubmit={e => {
                    e.preventDefault();
                    void act(async () => {
                        await mutate({action: 'saveDraft', dimensions});
                        setNotice('草稿已保存，请在下方预览并确认。');
                    });
                }}>
                    {dimensions.map((dimension, index) => <fieldset key={index} style={{
                        minWidth: 0,
                        margin: '12px 0',
                        border: '1px solid #dce5df'
                    }}>
                        <legend>维度 {index + 1}</legend>
                        <label>维度键<input required pattern="[a-zA-Z][a-zA-Z0-9_]{0,63}" maxLength={64}
                                            value={dimension.key}
                                            onChange={e => edit(index, {key: e.target.value})}/></label>
                        <label>显示名称<input required maxLength={80} value={dimension.label}
                                              onChange={e => edit(index, {label: e.target.value})}/></label>
                        <label>内容<textarea required maxLength={2000} value={dimension.value}
                                             onChange={e => edit(index, {value: e.target.value})}/></label>
                        <label><input type="checkbox" checked={dimension.enabled}
                                      onChange={e => edit(index, {enabled: e.target.checked})}/>启用</label>
                        <label>事实类型<select value={dimension.factKind}
                                               onChange={e => edit(index, {factKind: e.target.value as ProfileDimension['factKind']})}>
                            <option value="explicit">明确陈述</option>
                            <option value="inferred">推断</option>
                        </select></label>
                        <label>证据消息 ID（逗号分隔）<input maxLength={2019} value={dimension.evidenceIds.join(',')}
                                                           onChange={e => edit(index, {evidenceIds: e.target.value ? e.target.value.split(',').map(s => s.trim()) : []})}/></label>
                        <button type="button"
                                onClick={() => setDimensions(dimensions.filter((_, i) => i !== index))}>删除维度
                        </button>
                    </fieldset>)}
                    <button type="button" disabled={dimensions.length >= 50}
                            onClick={() => setDimensions([...dimensions, {
                                key: 'field_' + crypto.randomUUID().replaceAll('-', ''),
                                label: '',
                                value: '',
                                enabled: true,
                                factKind: 'explicit',
                                confirmation: 'pending',
                                evidenceIds: []
                            }])}>添加维度
                    </button>
                    <button type="submit">保存待确认草稿</button>
                </form>
                {conversationId && profile.kind === 'object' && <button onClick={() => void act(() => mutate({
                    action: profile.conversationIds.includes(conversationId) ? 'unlink' : 'link',
                    conversationId
                }))}>{profile.conversationIds.includes(conversationId) ? '解除当前会话关联' : '关联当前会话'}</button>}
                <h3>草稿预览</h3>
                {profile.drafts.filter(d => d.status === 'pending').length === 0 && <p>暂无待确认草稿。</p>}
                {profile.drafts.filter(d => d.status === 'pending').map(draft => <article key={draft.id} style={{
                    borderTop: '1px solid #dce5df',
                    padding: '12px 0'
                }}>
                    <p>基于版本 {draft.baseVersion} · 完整替换预览</p>
                    <ul>{draft.dimensions.map(d => <li key={d.key}>
                        <strong>{d.label}</strong>：{d.value}（{d.factKind === 'inferred' ? '推断' : '明确陈述'} · {d.enabled ? '启用' : '停用'} ·
                        待确认）{d.evidenceIds.length > 0 && <small> 证据：{d.evidenceIds.join(', ')}</small>}</li>)}</ul>
                    {profile.dimensions.filter(d => !draft.dimensions.some(next => next.key === d.key)).map(d => <p
                        key={d.key}>将删除：{d.label}</p>)}
                    <button onClick={() => setDimensions(draft.dimensions)}>载入编辑</button>
                    <button onClick={() => void act(() => mutate({action: 'confirm', draftId: draft.id}))}>确认此草稿
                    </button>
                    <button onClick={() => void act(() => mutate({action: 'reject', draftId: draft.id}))}>拒绝此草稿
                    </button>
                </article>)}
                <h3>历史版本</h3>
                {profile.versions.map(version => <details key={version.version}>
                    <summary>版本 {version.version}</summary>
                    <ul>{version.dimensions.map(d => <li
                        key={d.key}>{d.label}：{d.value}（{d.factKind === 'inferred' ? '推断' : '明确陈述'} · {d.enabled ? '启用' : '停用'}）</li>)}</ul>
                </details>)}
                {profile.nextVersionCursor && <button onClick={() => void act(async () => {
                    const more = await api<Detail>('/' + encodeURIComponent(profile.id) + '?beforeVersion=' + profile.nextVersionCursor);
                    setProfile({
                        ...profile,
                        versions: [...profile.versions, ...more.versions],
                        nextVersionCursor: more.nextVersionCursor
                    });
                })}>更早版本</button>}
            </>}
        </fieldset>
    </section>;
}
