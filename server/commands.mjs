import { commands } from './moderation.mjs';
import { purgeCommand } from './purge.mjs';
import { reportCommand } from './reports.mjs';

export const aboutCommand = {name: 'about', description: 'V-Mod, seine Funktionen und den Entwickler kennenlernen'};

export const registeredCommands = [...commands, purgeCommand, reportCommand, aboutCommand];
