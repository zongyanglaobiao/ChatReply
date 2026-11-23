'use client';
import {useCallback, useEffect, useState} from 'react';
import type {Session} from '../server/business/sessions';

export default function SessionsPanel() {
    const [sessions, setSessions] = useState<Session[]>([]), [loading, setLoading] = useState(true);
    const [pending, setPending] = useState<string | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState('');
    const [signedOut, setSignedOut] = useState(false);
    const load = useCallback(async (signal?: AbortSignal) => {
        try {
            const response = await fetch('/api/v1/auth/sessions', {
                headers: {'X-ChatReply': '1'},
                cache: 'no-store',
                signal
            });
            if (response.status === 401) {
                setSignedOut(true);
                setSessions([]);
                throw new Error('登录已过期，请重新登录。');
            }
            if (!response.ok) throw new Error('无法加载设备会话，请重试。');
            const value = await response.json();
            if (signal?.aborted) return;
            setSessions(value.data);
            setSignedOut(false);
            setError('');
        } catch (e) {
            if (!signal?.aborted) setError(e instanceof Error ? e.message : '无法加载设备会话，请重试。');
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, []);
    useEffect(() => {
        const controller = new AbortController();
        void Promise.resolve().then(() => {
            if (!controller.signal.aborted) return load(controller.signal);
        });
        return () => controller.abort();
    }, [load]);

    async function revoke(session: Session) {
        if (!window.confirm(session.current ? '退出当前设备后需要重新登录，确认退出？' : '确认退出此设备会话？')) return;
        setPending(session.id);
        setError('');
        setNotice('');
        try {
            const response = await fetch('/api/v1/auth/sessions/' + encodeURIComponent(session.id), {
                method: 'DELETE',
                headers: {'X-ChatReply': '1'}
            });
            if (response.status === 401) {
                setSignedOut(true);
                setSessions([]);
                throw new Error('登录已过期，请重新登录。');
            }
            if (response.status === 404) {
                await load();
                throw new Error('此会话已不存在，列表已更新。');
            }
            if (!response.ok) throw new Error('退出失败，请重试。');
            setSessions(items => items.filter(item => item.id !== session.id));
            if (session.current) {
                setSignedOut(true);
                setSessions([]);
                setNotice('当前设备已退出，请重新登录。');
            } else setNotice('设备会话已退出。');
        } catch (e) {
            setError(e instanceof Error ? e.message : '退出失败，请重试。');
        } finally {
            setPending(null);
        }
    }

    return <section aria-label="设备会话" aria-busy={loading || pending !== null}>
        <h2>设备会话</h2>
        <p className="muted">管理已登录的会话。退出后，该会话将立即失效。</p>
        {error && <p role="alert" className="error">{error}</p>}
        <p role="status" className="notice">{loading ? '正在加载设备会话…' : notice}</p>
        {signedOut ? <button type="button" onClick={() => window.location.reload()}>重新登录</button> : <>
            <button type="button" disabled={loading || pending !== null} onClick={() => {
                setLoading(true);
                setError('');
                setNotice('');
                void load();
            }}>{error ? '重试' : '刷新列表'}</button>
            {!loading && !error && sessions.length === 0 && <p>暂无有效设备会话。</p>}
            <ul style={{paddingInlineStart: 20}}>{sessions.map(session => <li key={session.id} style={{
                marginBlock: 16,
                overflowWrap: 'anywhere'
            }}>
                <strong>{session.current ? '当前设备' : '其他设备会话'}</strong>
                <div className="muted">会话 ID：{session.id}</div>
                <div>到期时间：
                    <time
                        dateTime={new Date(session.expiresAt).toISOString()}>{new Date(session.expiresAt).toLocaleString('zh-CN')}</time>
                </div>
                <button type="button" disabled={loading || pending !== null} onClick={() => void revoke(session)}
                        aria-label={`退出${session.current ? '当前设备' : `会话 ${session.id}`}`}>{pending === session.id ? '正在退出…' : session.current ? '退出当前设备' : '退出此会话'}</button>
            </li>)}</ul>
        </>}
    </section>;
}
