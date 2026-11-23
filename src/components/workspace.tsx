'use client';
import {useCallback, useEffect, useState} from 'react';
import ProfilesPanel from './profiles-panel';
import SessionsPanel from './sessions-panel';
import AuditPanel from './audit-panel';
import MemoriesPanel from './memories-panel';
import TemplatesPanel from './templates-panel';
import MaterialsPanel from './materials-panel';

type Conversation = { id: string; name: string; status: string };
type Candidate = { text: string; strategy: string };
type Generation = {
    id: string;
    status: string;
    input: { kind: 'chat' | 'reply'; text: string; intent: string; style: string };
    result: { text?: string; candidates?: Candidate[] } | null;
    error: string | null;
    selected: number | null;
    sent: boolean;
    model: string | null
};
type Detail = {
    conversation: Conversation;
    messages: { id: string; role: string; content: string }[];
    generations: Generation[]
};
const errors: Record<string, string> = {
    INVALID_CREDENTIALS: '邮箱或密码错误',
    AUTH_REQUIRED: '请重新登录',
    EMAIL_EXISTS: '邮箱已注册',
    NAME_CONFLICT: '已有同名会话，请使用其他名称',
    RATE_LIMITED: '请求过于频繁，请稍后再试',
    MODEL_NOT_CONFIGURED: '模型尚未配置',
    VALIDATION_ERROR: '请检查输入内容',
    AI_INVALID_OUTPUT: '模型返回格式不符合要求，请重新生成',
    AI_HTTP_429: '模型额度不足或请求受限',
    AI_HTTP_401: '模型密钥无效',
    WORKER_INTERRUPTED: '服务中断，请手动重试'
};
let refreshing: Promise<Response> | null = null;
errors.AI_HTTP_402 = 'MiniMax 返回 402：请检查账户余额或模型付费权限';
errors.AI_INSUFFICIENT_BALANCE = 'MiniMax 账户余额不足（1008），充值后可重新生成';

async function api(path: string, method = 'GET', body?: unknown, key?: string): Promise<unknown> {
    const send = () => fetch('/api/v1/' + path, {
        method,
        headers: {'Content-Type': 'application/json', 'X-ChatReply': '1', ...(key ? {'Idempotency-Key': key} : {})},
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    let response = await send();
    if (response.status === 401 && (!path.startsWith('auth/') || path === 'auth/me')) {
        refreshing ??= fetch('/api/v1/auth/refresh', {method: 'POST', headers: {'X-ChatReply': '1'}}).finally(() => {
            refreshing = null;
        });
        if ((await refreshing).ok) response = await send();
    }
    const value = await response.json();
    if (!response.ok) throw new Error(errors[value.error] || value.error || '请求失败');
    return value.data;
}

export default function Workspace() {
    const [panel, setPanel] = useState<'conversation' | 'profiles' | 'sessions' | 'audit' | 'memories' | 'templates' | 'materials'>('conversation');
    const [templateId, setTemplateId] = useState(''), [templates, setTemplates] = useState<{
        id: string;
        name: string;
        feature: string
    }[]>([]);
    const [useMemory, setUseMemory] = useState(false);
    const [useSelf, setUseSelf] = useState(false), [useObject, setUseObject] = useState(false), [parentId, setParentId] = useState<string | undefined>();
    const [user, setUser] = useState<{
        email: string
    } | null>(null), [boot, setBoot] = useState(true), [register, setRegister] = useState(false);
    const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    const [items, setItems] = useState<Conversation[]>([]), [filter, setFilter] = useState('active'), [active, setActive] = useState(''), [detail, setDetail] = useState<Detail | null>(null);
    const [name, setName] = useState(''), [kind, setKind] = useState<'chat' | 'reply'>('reply'), [text, setText] = useState(''), [intent, setIntent] = useState(''), [style, setStyle] = useState('自然'), [external, setExternal] = useState(false), [history, setHistory] = useState(false), [notice, setNotice] = useState('');
    const loadList = useCallback(async () => {
        setItems(await api('conversations?status=' + filter) as Conversation[]);
    }, [filter]);
    const loadDetail = useCallback(async () => {
        if (active) setDetail(await api('conversations/' + active) as Detail);
    }, [active]);
    useEffect(() => {
        void api('auth/me').then(u => setUser(u as { email: string })).catch(() => {
        }).finally(() => setBoot(false));
    }, []);
    useEffect(() => {
        if (!user) return;
        let live = true;
        void api('conversations?status=' + filter).then(data => {
            if (live) setItems(data as Conversation[]);
        }).catch(e => {
            if (live) setError(e.message);
        });
        return () => {
            live = false;
        };
    }, [user, filter]);
    useEffect(() => {
        if (!active) return;
        let live = true;
        const fetchDetail = async () => {
            try {
                const d = await api('conversations/' + active) as Detail;
                if (live) setDetail(d);
            } catch (e) {
                if (live) setError((e as Error).message);
            }
        };
        void fetchDetail();
        const timer = setInterval(fetchDetail, 2000);
        return () => {
            live = false;
            clearInterval(timer);
        };
    }, [active]);

    async function act(operation: () => Promise<void>) {
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await operation();
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setBusy(false);
        }
    }

    async function auth(event: React.FormEvent) {
        event.preventDefault();
        await act(async () => {
            setUser(await api('auth/' + (register ? 'register' : 'login'), 'POST', {email, password}) as {
                email: string
            });
            setPassword('');
        });
    }

    async function create(event: React.FormEvent) {
        event.preventDefault();
        await act(async () => {
            const c = await api('conversations', 'POST', {name}) as Conversation;
            setName('');
            setFilter('active');
            setActive(c.id);
            await loadList();
        });
    }

    async function change(action: string, newName?: string) {
        await act(async () => {
            await api('conversations/' + active, 'PATCH', {action, ...(newName ? {name: newName} : {})});
            await loadList();
            if (action === 'rename') await loadDetail(); else {
                setActive('');
                setDetail(null);
            }
        });
    }

    async function generate(event: React.FormEvent) {
        event.preventDefault();
        await act(async () => {
            await api('conversations/' + active + '/generations', 'POST', {
                kind,
                text,
                intent,
                style,
                allowExternal: external,
                includeHistory: history,
                useSelfProfile: useSelf,
                useObjectProfile: useObject,
                useMemory,
                parentId, ...(templateId ? {templateId} : {})
            }, crypto.randomUUID());
            setText('');
            setParentId(undefined);
            await loadDetail();
        });
    }

    async function action(g: Generation, action: string, index?: number) {
        await act(async () => {
            await api('generations/' + g.id + '/actions', 'POST', {action, index});
            await loadDetail();
        });
    }

    if (boot) return <div className="loading">正在加载 ChatReply…</div>;
    if (!user) return <main className="auth-shell">
        <header className="brandline"><span className="logo">CR</span><strong>ChatReply</strong></header>
        <div className="auth-layout">
            <section className="auth-copy"><p className="eyebrow">把话说得更合适</p><h1>理解消息，<br/>找到你的表达。</h1>
                <p>结合你的意图，生成三种回复建议。<br/>由你选择如何表达。</p>
                <div className="sample"><span>对方的消息</span><p>周末有空一起吃饭吗？</p><span>你的意图</span>
                    <p>愿意，但先确认时间</p></div>
            </section>
            <section className="auth-form"><h2>{register ? '创建账号' : '登录 ChatReply'}</h2><p
                className="muted">你的会话独立保存，仅本人可见。</p>
                <form onSubmit={auth}><label>邮箱<input type="email" autoComplete="email" value={email}
                                                        onChange={e => setEmail(e.target.value)}
                                                        required/></label><label>密码<input type="password"
                                                                                            minLength={12}
                                                                                            maxLength={128}
                                                                                            autoComplete={register ? 'new-password' : 'current-password'}
                                                                                            value={password}
                                                                                            onChange={e => setPassword(e.target.value)}
                                                                                            required/></label><p
                    className="hint">至少 12 个字符。本阶段暂不支持找回密码。</p>{error &&
                    <p role="alert" className="error">{error}</p>}
                    <button className="primary full"
                            disabled={busy}>{busy ? '处理中…' : register ? '注册并登录' : '登录'}</button>
                </form>
                <button className="text-button" onClick={() => {
                    setRegister(!register);
                    setError('');
                }}>{register ? '已有账号？登录' : '还没有账号？注册'}</button>
                <p className="dev-note">开发验证环境 · 请勿提交真实敏感聊天</p></section>
        </div>
    </main>;
    return <div className="workspace">
        <aside className="sidebar">
            <header className="brandline"><span className="logo">CR</span><strong>ChatReply</strong></header>
            <form className="create" onSubmit={create}><input aria-label="新会话名称" placeholder="新会话名称"
                                                              maxLength={80} value={name}
                                                              onChange={e => setName(e.target.value)} required/>
                <button title="创建会话" aria-label="创建会话" disabled={busy}>＋</button>
            </form>
            <label className="filter-label">会话列表<select value={filter} onChange={e => {
                setFilter(e.target.value);
                setActive('');
                setDetail(null);
            }}>
                <option value="active">进行中</option>
                <option value="archived">已归档</option>
                <option value="trashed">回收站</option>
            </select></label>
            <nav className="conversation-list">{items.map(c => <button key={c.id}
                                                                       className={active === c.id ? 'chosen' : ''}
                                                                       onClick={() => {
                                                                           setActive(c.id);
                                                                           setDetail(null);
                                                                           setPanel('conversation');
                                                                           setError('');
                                                                       }}>{c.name}</button>)}{!items.length &&
                <p className="empty-list">暂无会话</p>}</nav>
            <nav className="management-nav" aria-label="工作区功能">
                <button onClick={() => setPanel('conversation')}>会话</button>
                <button onClick={() => setPanel('profiles')}>画像管理</button>
                <button onClick={() => setPanel('materials')}>资料导入</button>
                <button onClick={() => setPanel('memories')}>记忆管理</button>
                <button onClick={() => setPanel('templates')}>Prompt 模板</button>
                <button onClick={() => setPanel('audit')}>调用记录</button>
                <button onClick={() => setPanel('sessions')}>登录设备</button>
            </nav>
            <div className="account"><span title={user.email}>{user.email}</span>
                <button onClick={() => void act(async () => {
                    await api('auth/logout', 'POST');
                    setUser(null);
                    setActive('');
                    setDetail(null);
                })}>退出登录
                </button>
            </div>
        </aside>
        <main className="work-main">
            <header className="work-header">
                <div><h1>{detail?.conversation.name || '会话工作台'}</h1><span
                    className="muted">MiniMax · AI 回复辅助</span></div>
                {detail && <div className="tools">
                    <button title="重命名" onClick={() => {
                        const next = window.prompt('会话名称', detail.conversation.name);
                        if (next) void change('rename', next);
                    }}>重命名
                    </button>
                    {detail.conversation.status === 'active' ? <>
                        <button onClick={() => void change('archive')}>归档</button>
                        <button onClick={() => {
                            if (window.confirm('移入回收站？')) void change('trash');
                        }}>删除
                        </button>
                    </> : <button onClick={() => void change('restore')}>恢复</button>}</div>}</header>
            {error && <div className="error banner" role="alert">{error}</div>}{notice &&
            <div className="notice banner" role="status">{notice}</div>}
            {panel === 'materials' ? (active ? <MaterialsPanel conversationId={active}/> :
                <div className="empty-state">请先选择会话</div>) : panel === 'memories' ? (active ?
                <MemoriesPanel conversationId={active}/> :
                <div className="empty-state">请先选择会话</div>) : panel === 'templates' ?
                <TemplatesPanel/> : panel === 'profiles' ?
                    <ProfilesPanel conversationId={active || undefined}/> : panel === 'sessions' ?
                        <SessionsPanel/> : panel === 'audit' ? <AuditPanel/> : !detail ?
                            <div className="empty-state"><span className="empty-icon">↗</span>
                                <h2>{active ? '正在加载会话…' : '从一条消息开始'}</h2>
                                <p>创建或选择一个会话，整理对方的消息和你的意图。</p></div> :
                            <div className="work-content">
                                <div className="mode-tabs" role="tablist">
                                    <button role="tab" aria-selected={kind === 'reply'} onClick={() => {
                                        setKind('reply');
                                        setTemplateId('');
                                    }}>智能回复
                                    </button>
                                    <button role="tab" aria-selected={kind === 'chat'} onClick={() => {
                                        setKind('chat');
                                        setTemplateId('');
                                    }}>普通对话
                                    </button>
                                </div>
                                <div className="conversation-body">
                                    {detail.messages.length > 0 &&
                                        <section className="history"><h2>对话记录</h2>{detail.messages.map(m => <div
                                            className={'message ' + m.role} key={m.id}>
                                            <span>{m.role === 'assistant' ? 'AI' : m.role === 'sent' ? '你标记的实际发送' : '你'}</span>
                                            <p>{m.content}</p></div>)}</section>}
                                    {detail.generations.filter(g => g.input.kind === 'reply' || g.status !== 'succeeded').map(g =>
                                        <section className="generation" key={g.id}>
                                            <div className="generation-heading">
                                                <span>{g.input.kind === 'reply' ? '回复建议' : '普通对话'}</span><small>{g.model || 'MiniMax'} · {g.status === 'succeeded' ? '已完成' : g.status === 'queued' ? '排队中' : g.status === 'running' ? '生成中' : g.status === 'cancelled' ? '已取消' : '未完成'}</small>
                                            </div>
                                            <blockquote>{g.input.text}</blockquote>
                                            {['queued', 'running'].includes(g.status) &&
                                                <div className="pending-row"><span>正在准备适合当前意图的表达…</span>
                                                    <button onClick={() => void action(g, 'cancel')}>取消</button>
                                                </div>}{g.error &&
                                            <p className="error">{errors[g.error] || '模型调用失败，请检查配置或稍后重试'}</p>}{g.result?.candidates?.map((c, i) =>
                                            <article className="candidate" key={i}>
                                                <div
                                                    className="candidate-index">{String(i + 1).padStart(2, '0')}{g.selected === i &&
                                                    <span>已选择</span>}</div>
                                                <p>{c.text}</p><small>{c.strategy}</small>
                                                <div className="candidate-actions">
                                                    <button onClick={() => void act(async () => {
                                                        await navigator.clipboard.writeText(c.text);
                                                        setNotice('已复制回复');
                                                    })}>复制
                                                    </button>
                                                    <button disabled={busy}
                                                            onClick={() => void action(g, 'select', i)}>选择
                                                    </button>
                                                    <button disabled={g.sent || busy} onClick={() => {
                                                        if (window.confirm('确认将此内容标记为你实际发送的消息？系统不会替你发送。')) void action(g, 'sent', i);
                                                    }}>{g.sent ? '已标记发送' : '标记实际发送'}</button>
                                                </div>
                                            </article>)}{!['queued', 'running'].includes(g.status) && detail.conversation.status === 'active' &&
                                            <button className="text-button" onClick={() => {
                                                setParentId(g.id);
                                                setKind(g.input.kind);
                                                setText(g.input.text);
                                                setIntent(g.input.intent);
                                                setStyle(g.input.style);
                                                setNotice('已填回输入，可修改要求后重新生成。');
                                            }}>修改要求 / 重新生成</button>}</section>)}
                                    {!detail.generations.length && !detail.messages.length &&
                                        <div className="welcome"><h2>你想怎么回应？</h2><p>贴入对方消息，再告诉 AI
                                            你的意图。</p></div>}</div>
                                {detail.conversation.status === 'active' ?
                                    <form className="composer" onSubmit={generate}>
                                        <label>{kind === 'reply' ? '对方消息' : '你的消息'}<textarea value={text}
                                                                                                     onChange={e => setText(e.target.value)}
                                                                                                     required
                                                                                                     maxLength={8000}
                                                                                                     placeholder={kind === 'reply' ? '粘贴你想回复的消息…' : '向 AI 提问，或讨论沟通方式…'}/></label>{kind === 'reply' &&
                                        <div className="constraint-row"><label>你的意图（选填）<input value={intent}
                                                                                                    maxLength={2000}
                                                                                                    onChange={e => setIntent(e.target.value)}
                                                                                                    placeholder="例如：礼貌拒绝，保留后续机会"/></label><label>回复风格<select
                                            value={style} onChange={e => setStyle(e.target.value)}>
                                            <option>自然</option>
                                            <option>礼貌</option>
                                            <option>幽默</option>
                                            <option>简洁</option>
                                            <option>温暖</option>
                                        </select></label></div>}<label className="template-picker">Prompt 模板<select
                                        value={templateId}
                                        onFocus={() => void api('templates?feature=' + kind).then(data => setTemplates((data as {
                                            items: { id: string; name: string; feature: string }[]
                                        }).items)).catch(e => setError(e.message))}
                                        onChange={e => setTemplateId(e.target.value)}>
                                        <option value="">系统默认模板</option>
                                        {templates.filter(t => t.feature === kind).map(t => <option key={t.id}
                                                                                                    value={t.id}>{t.name}</option>)}
                                    </select></label>
                                        <div className="privacy"><label><input type="checkbox" checked={external}
                                                                               onChange={e => setExternal(e.target.checked)}/>允许将本次输入发送给
                                            MiniMax</label><label><input type="checkbox" checked={history}
                                                                         onChange={e => setHistory(e.target.checked)}/>附带近期会话记录</label><label><input
                                            type="checkbox" checked={useSelf}
                                            onChange={e => setUseSelf(e.target.checked)}/>使用已确认用户画像</label><label><input
                                            type="checkbox" checked={useObject}
                                            onChange={e => setUseObject(e.target.checked)}/>使用已确认对象画像</label><label><input
                                            type="checkbox" checked={useMemory}
                                            onChange={e => setUseMemory(e.target.checked)}/>使用已确认记忆</label></div>
                                        <div className="send-row"><small>建议不会自动发送给任何人</small>
                                            <button className="primary"
                                                    disabled={busy || !external || !text.trim()}>{busy ? '提交中…' : kind === 'reply' ? '生成三条回复' : '发送给 AI'}</button>
                                        </div>
                                    </form> : <div
                                        className="archived-note">会话已{detail.conversation.status === 'trashed' ? '移入回收站' : '归档'}，恢复后可继续生成。开发阶段尚未启用到期物理清理。</div>}
                            </div>}
        </main>
    </div>;
}
