# V-Mod

**Self-hosted Discord moderation with a local AI, configurable AutoMod, linked accounts, searchable case history, and a multilingual dashboard.**

V-Mod is built by Mr Tonno for moderation teams that need to explain decisions after the fact. A moderator can open a member’s case history during an appeal and see why a timeout was issued. Administrators choose which events and fields appear in each Discord log channel. Each installation uses its own Discord application and manages one selected server.

## Quick start on Windows

1. Install [Node.js](https://nodejs.org/) 22.13 or newer. Node.js 24 is recommended.
2. Install and start [Ollama for Windows](https://ollama.com/download/windows). Download a local model and confirm its exact name:

   ```powershell
   ollama pull gemma3:4b
   ollama list
   ```

3. On GitHub, select **Code → Download ZIP**, then extract the entire archive into a permanent folder such as `C:\Bots\V-Mod`.
4. Double-click **Start-VMod.cmd**. On the first run it installs the dependencies, builds the dashboard, and opens [localhost:4317](http://localhost:4317). Keep the program window open while the bot is running.
5. Use the **Language** selector in the sidebar to choose **English**, **Deutsch**, or **Español**. The dashboard opens in English by default and remembers your choice in this browser.
6. Open the AI settings, choose your installed model and local Ollama address, save, and test the connection. The playground lets you test text and supported images before connecting a live server.

## Connect your Discord server

1. Create a **New Application** in the [Discord Developer Portal](https://discord.com/developers/applications). Under **Bot**, generate your token and enable **Message Content Intent**. Enable **Server Members Intent** if you plan to use join-based raid protection.
2. Open the dashboard’s connections page, enter the token, save it and connect. Keep the token in your own installation.
3. Follow the dashboard invite link to add V-Mod to your server. Select the server and a private channel for AI review messages, save, and send a test message.
4. Place the bot’s role above the members it will moderate. Grant channel access, message history and send permissions, plus the specific rights for the features you use, such as managing messages, moderating members, kicking, banning or viewing the audit log. Channel overrides also apply.

### Configure your team

Open the moderation audit settings and assign moderator and bot-admin roles. Select a private staff case channel for shared Discord V2 confirmations. Actual moderation actions also respect Discord permissions and role hierarchy.

Create log routes for individual channels. For example, a public channel can show the member and reason, while the staff channel also shows the moderator, result and time. Under linked accounts, search for two members and add them to a pool. Linking another account to either member extends the group. Check the pool with `/showalt` before applying a group timeout or ban.

### Configure rules and test decisions

Add rules individually or import a block of rules for the local AI to turn into drafts. Review the proposed categories and actions before saving. Configure exclusions for the channels, roles and users that need them.

In learning mode the team can confirm a category, correct it, mark a message as harmless or flag missing context. Relevant reviewed examples inform later checks. Model weights are not retrained. Automatic AI actions require an eligible rule and explicit activation. Restarting the program returns active AI moderation to learning mode.

AutoMod has separate switches and thresholds for repeated messages, flooding, excessive emoji and mentions, invitations, domains and blocked words. Use its simulator before enabling a filter in a busy channel. Manual moderation commands perform real Discord actions.

## Commands

| Command | Purpose |
| --- | --- |
| `/about` | Learn about V-Mod and its developer |
| `/warn`, `/kick` | Warn or remove a member |
| `/timeout`, `/untimeout` | Apply or lift a timeout across a linked account pool |
| `/ban`, `/unban` | Ban or unban linked accounts |
| `/fall`, `/modfall` | Find a case by ID or open an account’s moderation history |
| `/showalt`, `/addalt`, `/removealt` | Inspect, link or unlink accounts |
| `/purge` | Preview and remove messages from the current channel |
| Message menu → Apps → **Nachricht melden** | Report the selected message |

For an appeal, use `/modfall user:@member`. If the member has left or been banned, use the `id` option. The dashboard command reference lists the registered commands, required and optional parameters, and usage examples.

## Additional features

- **AI chat** replies in the configured channel without requiring a mention. The bot name and persona can be customized.
- **AI moderation** checks enabled rules, reply context and supported Discord images (PNG, JPEG and WebP). Staff can inspect the decision and give feedback.
- **Audit and raid protection** provide configurable event routes, channel filters and controls. The system log records connection and processing errors.

## Operation, updates and backups

Close the bot with **Stop-VMod.cmd** or press **Ctrl+C** in its program window. Closing the dashboard tab leaves the process running. Sleep or shutdown interrupts moderation. After testing the connection, automatic connection on startup can be enabled in settings.

Double-click **Update-VMod.cmd** in your installation folder. It checks the version on the **main** branch of **iAntoniio/vmod**, downloads the source at the exact checked commit, verifies each file and builds the dashboard before replacing the application. An instance that was running is restarted. The updater keeps your local data and credentials. Local changes inside the application's source directories are replaced by the published version.

The dashboard checks for updates on startup and every six hours. By default, the selected moderation log channel also receives at most one update reminder per 24 hours per server. Turn off **Discord update notifications** in **Settings** and save to keep only the dashboard alert.

**For maintainers:** For each public update, increase the stable version in both package files (for example, run `npm version patch --no-git-tag-version`), then push the full source to `main`. Installations compare semantic versions. Version 0.2.0 is the first version with the updater.

**First installation of the updater or manual recovery:** To update from a ZIP, stop the bot and privately back up the entire `data/` folder. Extract the new release separately, copy your previous data folder into it, and start under the same Windows account. This preserves your configuration and case history while rebuilding the dashboard.

- `data/void.sqlite` stores settings and moderation records. Back up the entire folder while the bot is stopped.
- `data/secrets.json` stores credentials. On Windows, DPAPI ties them to your Windows account. A move to another computer may require entering the bot token again.
- The dashboard configuration export covers settings. Keep backups, exports and credentials private. The dashboard listens on loopback and is designed for local access.
- AI inference uses a locally installed Ollama model. Discord connectivity, package installation and model downloads require internet access.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Dashboard does not open | Check the starter window for errors, then open `http://localhost:4317` manually. |
| Model or Ollama unavailable | Start Ollama, use `ollama list` to confirm the model name, save and retest. |
| Slash commands missing | Check the selected server and connection. Invite the bot with the `bot` and `applications.commands` scopes. |
| Action failed | Read the case result. Check bot and moderator permissions, channel overrides and role hierarchy. |
| Empty AI inbox | Check the mode, AI connection, rules, exclusions and log channel. Ordinary conversations usually produce no case. |

## Development

```powershell
npm ci
npm run check
npm start
```

The check command runs the automated tests and builds the React dashboard. To exercise the actual installed model with sample messages, run `node scripts/check-calibration.mjs`. It uses the local configuration and counts toward the daily AI request limit.

| Directory | Contents |
| --- | --- |
| `server/` | Discord integration, moderation, local API, Ollama and SQLite |
| `web/`, `public/` | Dashboard, interface translations and static assets |
| `shared/`, `scripts/`, `tests/` | Shared configuration, utilities and tests |
