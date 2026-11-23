import type Database from 'better-sqlite3';
import type {Input} from './store';
import {conversation, history} from './store';
import {retrieveMemories} from './memories';

type Dimension = { key: string; value: string; enabled: boolean; confirmation: string; factKind: string };

export function buildContext(db: Database.Database, user: string, id: string, input: Input) {
    conversation(db, user, id);
    const rows = db.prepare("SELECT p.id,p.kind,p.current_version,v.dimensions_json FROM profiles p JOIN profile_versions v ON v.profile_id=p.id AND v.version=p.current_version WHERE p.user_id=? AND (p.kind='self' OR p.id IN (SELECT profile_id FROM conversation_profile_links WHERE user_id=? AND conversation_id=?))").all(user, user, id) as {
        id: string;
        kind: string;
        current_version: number;
        dimensions_json: string
    }[];
    const profiles = rows.filter(p => p.kind === 'self' ? input.useSelfProfile === true : input.useObjectProfile === true).map(p => ({
        id: p.id,
        version: p.current_version,
        kind: p.kind,
        dimensions: (JSON.parse(p.dimensions_json) as Dimension[]).filter(d => d.enabled && d.confirmation === 'confirmed').map(d => ({
            key: d.key,
            value: d.value,
            factKind: d.factKind
        }))
    }));
    const messages = input.includeHistory ? history(db, user, id).slice(-12).map(m => ({
        id: m.id,
        role: m.role,
        content: m.content.slice(0, 1500)
    })) : [];
    const memories = input.useMemory ? retrieveMemories(db, user, id, input.text) : [];
    return {
        payload: {
            profiles,
            memories: memories.map(m => ({content: m.content, factKind: m.factKind})),
            history: messages.map(({role, content}) => ({role, content})),
            message: input.text,
            intent: input.intent,
            style: input.style
        },
        manifest: {
            memoryVersions: memories.map(m => ({id: m.id, version: m.version})),
            profileVersions: profiles.map(p => ({id: p.id, version: p.version, keys: p.dimensions.map(d => d.key)})),
            historyIds: messages.map(m => m.id),
            historyEnabled: input.includeHistory,
            selfProfileEnabled: !!input.useSelfProfile,
            objectProfileEnabled: !!input.useObjectProfile
        }
    };
}
