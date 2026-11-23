import OpenAI, {APIError} from 'openai';

export interface ModelConfig {
    baseURL: string;
    apiKey: string;
    model: string;
    maxOutputTokens?: number;
    reasoningEffort?: 'low'
}

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

function messages(prompt: string | ChatMessage[]): ChatMessage[] {
    return typeof prompt === 'string' ? [{role: 'user', content: prompt}] : prompt;
}

function upstreamError(error: APIError) {
    if (error.status === 402 || error.type === 'insufficient_balance_error') return new Error('AI_INSUFFICIENT_BALANCE');
    return new Error(`AI_HTTP_${error.status || 'NETWORK'}`);
}

export async function chatStream(config: ModelConfig, prompt: string | ChatMessage[], signal?: AbortSignal) {
    const client = new OpenAI({
        apiKey: config.apiKey, baseURL: config.baseURL, maxRetries: 0, timeout: 30000,
        fetch: (url, init) => fetch(url, {...init, redirect: 'error'})
    });
    try {
        const stream = await client.chat.completions.create({
            model: config.model,
            messages: messages(prompt),
            stream: true, ...(config.maxOutputTokens ? {max_completion_tokens: config.maxOutputTokens} : {}), ...(config.reasoningEffort ? {reasoning_effort: config.reasoningEffort} : {})
        }, {signal});
        let text = '';
        let finished = false;
        for await(const chunk of stream) {
            const choice = chunk.choices[0];
            text += choice?.delta.content || '';
            if (choice?.finish_reason === 'stop') finished = true;
        }
        if (!finished || !text) throw new Error('AI_INVALID_OUTPUT');
        return text;
    } catch (error) {
        if (signal?.aborted) throw new Error('AI_CANCELLED');
        if (error instanceof OpenAI.APIError) throw upstreamError(error);
        if (error instanceof Error && error.message === 'AI_INVALID_OUTPUT') throw error;
        throw new Error('AI_NETWORK_ERROR');
    }
}

export async function chat(config: ModelConfig, prompt: string | ChatMessage[], signal?: AbortSignal) {
    const client = new OpenAI({
        apiKey: config.apiKey, baseURL: config.baseURL, maxRetries: 0, timeout: 30000,
        fetch: (url, init) => fetch(url, {...init, redirect: 'error'})
    });
    try {
        const result = await client.chat.completions.create({
            model: config.model,
            messages: messages(prompt), ...(config.maxOutputTokens ? {max_completion_tokens: config.maxOutputTokens} : {}), ...(config.reasoningEffort ? {reasoning_effort: config.reasoningEffort} : {})
        }, {signal});
        const choice = result.choices[0];
        if (choice?.finish_reason !== 'stop' || !choice.message.content) throw new Error('AI_INVALID_OUTPUT');
        return {
            text: choice.message.content,
            usage: result.usage ? {input: result.usage.prompt_tokens, output: result.usage.completion_tokens} : null
        };
    } catch (error) {
        if (signal?.aborted) throw new Error('AI_CANCELLED');
        if (error instanceof OpenAI.APIError) throw upstreamError(error);
        if (error instanceof Error && error.message === 'AI_INVALID_OUTPUT') throw error;
        throw new Error(signal?.aborted ? 'AI_CANCELLED' : 'AI_NETWORK_ERROR');
    }
}
