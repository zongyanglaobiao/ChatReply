'use client';
import {useEffect, useState} from 'react';

type Call = {
    id: string;
    model: string;
    status: string;
    created_at: number;
    completed_at: number | null;
    error_code: string | null;
    usage_json: string | null;
    context_manifest_json: string
};
export default function AuditPanel() {
    const [calls, setCalls] = useState<Call[]>([]), [error, setError] = useState('');
    useEffect(() => {
        void fetch('/api/v1/ai-calls').then(async r => {
            if (!r.ok) throw new Error('读取调用记录失败，请重新登录');
            setCalls((await r.json()).data);
        }).catch(e => setError(e.message));
    }, []);
    return <section className="management-panel"><h2>AI 调用记录</h2><p className="muted">显示实际模型、调用状态、Token
        和使用来源，不保存密钥或完整提示正文。</p>{error && <p className="error">{error}</p>}{!calls.length &&
        <p>暂无调用记录</p>}{calls.map(c => <article className="candidate" key={c.id}><strong>{c.model}</strong>
        <p>{new Date(c.created_at).toLocaleString()} · {c.status} · {c.completed_at ? c.completed_at - c.created_at + ' ms' : '运行中'}</p>{c.error_code &&
            <p className="error">{c.error_code === 'AI_INSUFFICIENT_BALANCE' ? 'MiniMax 账户余额不足（1008）' : c.error_code}</p>}
        <p>Token：{c.usage_json && c.usage_json !== 'null' ? c.usage_json : '供应商未返回'}</p>
        <details>
            <summary>查看上下文来源</summary>
            <pre>{JSON.stringify(JSON.parse(c.context_manifest_json), null, 2)}</pre>
        </details>
    </article>)}</section>;
}
