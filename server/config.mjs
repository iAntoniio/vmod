import {autoModSchema} from './automod.mjs';
import {defaultAutoMod} from '../shared/automod.mjs';
import { z } from 'zod';
import { createHash } from 'node:crypto';

const snowflake = z.string().regex(/^\d{17,20}$/);
const optionalId = z.union([z.literal(''), snowflake]);
export const actionSchema = z.enum(['review', 'delete', 'warn', 'timeout']);
export const ruleSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,50}$/),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().min(10).max(2000),
  enabled: z.boolean(), automatic: z.boolean(), action: actionSchema,
});
export const configSchema = z.object({
  automod:autoModSchema,
  ollamaOutputTokens:z.number().int().min(256).max(4096).default(2048),
  chatChannel:optionalId.default(''), chatName:z.string().trim().min(1).max(80).default('VoidBot'), chatIdentity:z.string().trim().min(1).max(4000).default('Du bist das neugierige Maskottchen von Void. Antworte auf Deutsch, locker und kurz.'),
  guildId: optionalId, logChannelId: optionalId,
  mode: z.enum(['shadow', 'active', 'paused']),
  provider: z.literal('ollama'),
  model: z.string().trim().min(1).max(100).regex(/^[a-zA-Z0-9._:/-]+$/),
  ollamaUrl: z.enum(['http://127.0.0.1:11434', 'http://localhost:11434']),
  scanImages: z.boolean(), scanEdits: z.boolean(),
  contextCount: z.number().int().min(0).max(12),
  confidenceThreshold: z.number().min(0.8).max(1),
  timeoutMinutes: z.number().int().min(1).max(60),
  sampleRate: z.number().min(0).max(1),
  dailyRequestLimit: z.number().int().min(10).max(100000),
  retentionDays: z.number().int().min(1).max(90),
  discordUpdateNotices: z.boolean().default(true),
  reportLanguage:z.enum(['de','en','es']).optional(),
  autoConnect: z.boolean(),
  excludedChannels: z.array(snowflake).max(200),
  excludedRoles: z.array(snowflake).max(200),
  excludedUsers: z.array(snowflake).max(500),
  rules: z.array(ruleSchema).min(1).max(30),
}).strict().refine(c => new Set(c.rules.map(r=>r.id)).size === c.rules.length, 'Regel-IDs müssen eindeutig sein.');

export const defaults = {
  automod:defaultAutoMod,
  ollamaOutputTokens:2048,
  guildId: '', logChannelId: '', mode: 'shadow', provider: 'ollama', model: 'gemma3:4b',
  ollamaUrl: 'http://127.0.0.1:11434', scanImages: true, scanEdits: true, contextCount: 6,
  confidenceThreshold: 0.95, timeoutMinutes: 5, sampleRate: 0.05, dailyRequestLimit: 1500,
  discordUpdateNotices:true, retentionDays: 14, autoConnect: false,
  excludedChannels: [], excludedRoles: [], excludedUsers: [],
  rules: [
    { id: 'respect', name: 'Respektvoller Umgang', description: 'Keine gezielten persönlichen Beleidigungen, anhaltende Belästigung oder ernsthaften Drohungen. Einvernehmliches Necken und harmlose Umgangssprache allein sind kein Verstoß. Bei fehlendem Kontext zur Prüfung vorlegen.', enabled: true, automatic: false, action: 'warn' },
    { id: 'hate', name: 'Diskriminierung & Hass', description: 'Keine Abwertung oder Angriffe auf Personen oder Gruppen wegen Herkunft, Hautfarbe, Religion, Geschlecht, sexueller Orientierung oder Behinderung. Sachliche Diskussionen und eindeutig distanzierende Zitate berücksichtigen.', enabled: true, automatic: false, action: 'delete' },
    { id: 'privacy', name: 'Private Daten schützen', description: 'Keine Veröffentlichung fremder privater Adressen, Telefonnummern, Zugangsdaten oder identifizierender Daten ohne Zustimmung. Keine Doxxing-Drohungen. Öffentlich bekannte, nicht sensible Daten nicht pauschal sanktionieren.', enabled: true, automatic: false, action: 'delete' },
    { id: 'scam', name: 'Scam & schädlicher Spam', description: 'Keine Phishing-Versuche, betrügerischen Geschenke, Schadsoftware oder massenhaften störenden Wiederholungen. Ein Link oder eine wiederholte Nachricht allein beweist keinen Betrug oder Spam.', enabled: true, automatic: false, action: 'delete' },
    { id: 'nsfw', name: 'Explizite Inhalte', description: 'Keine sexuell expliziten Texte oder Bilder und keine drastischen Gewaltdarstellungen. Sachliche Aufklärung, harmlose Zuneigung und nicht explizite Witze sind erlaubt.', enabled: true, automatic: false, action: 'delete' },
  ],
};

export function migrateLocalConfig(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const {inputPrice, outputPrice, ...config} = value;
  if (config.provider === 'gemini') {
    config.provider = 'ollama';
    config.model = defaults.model;
  }
  return config;
}

export function policyVersion(c) {
  return createHash('sha256').update(JSON.stringify({ rules:c.rules.map(({automatic,...r})=>r), provider:c.provider, model:c.model, context:c.contextCount, images:c.scanImages })).digest('hex').slice(0,16);
}
export function aiVersion(c) { return `${c.provider}:${c.model}:${c.ollamaUrl}`; }
export function berlinDay(date = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone:'Europe/Berlin', year:'numeric', month:'2-digit', day:'2-digit' }).format(date); }
export const verdictSchema = z.object({
  verdict: z.enum(['allow','review','violation']), ruleId: z.string().max(50),
  confidence: z.number().min(0).max(1), reason: z.string().min(1).max(1200),
}).strict();
export function validateVerdict(value, config) {
  const v = verdictSchema.parse(value);
  if (v.verdict === 'violation' && !config.rules.some(r=>r.id===v.ruleId && r.enabled)) throw new Error('KI meldet eine unbekannte oder deaktivierte Regel.');
  if (v.verdict === 'allow') v.ruleId = '';
  return v;
}
