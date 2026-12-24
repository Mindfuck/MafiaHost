![Mafia · a city under a red moon](client/public/assets/themes/noir/city.png)

# Mafia

[Українська](README.md) · **English**

Host a live game of Mafia with webcams, a moderator panel and a separate OBS scene. Run the game on a computer you control or on a Linux VPS. Guests join in a browser without accounts. The code is available under the [MIT license](LICENSE).

[Download the game](#download-the-game) · [First game](#first-game) · [Host a match](#host-a-match) · [Streaming](#streaming) · [Troubleshooting](#recovery-and-troubleshooting) · [Report an issue](https://github.com/Mindfuck/MafiaHost/issues)

**Support the project** if you would like to. The game is free for everyone. On [Donatello](https://donatello.to/FimSuffix), include your idea in the message field. You can suggest a visual theme from $10 or a new game from $50, including the equivalent in local currency. On [Patreon](https://www.patreon.com/fimsuffix), the monthly tiers cover coffee for the host ($3), a theme suggestion ($10) or a game idea ($50). Fim Suffix reviews suggestions without guaranteeing implementation.

## Download the game

**Only the person running the server needs the download.** Players and a remote host open different links in a browser. We recommend Google Chrome. Allow camera and microphone access when prompted.

| Server computer | Latest stable ZIP |
|---|---|
| Windows 10/11 x64 | [Download for Windows](https://github.com/Mindfuck/MafiaHost/releases/latest/download/MafiaHost-win.zip) |
| Mac with Apple M-series chip | [Download for Apple Silicon](https://github.com/Mindfuck/MafiaHost/releases/latest/download/MafiaHost-macos-arm64.zip) |
| Mac with Intel processor | [Download for Intel Mac](https://github.com/Mindfuck/MafiaHost/releases/latest/download/MafiaHost-macos-x64.zip) |
| Linux x64 | [Download for Linux](https://github.com/Mindfuck/MafiaHost/releases/latest/download/MafiaHost-linux.zip) |

[All releases](https://github.com/Mindfuck/MafiaHost/releases) · [SHA-256 checksums](https://github.com/Mindfuck/MafiaHost/releases/latest/download/SHA256SUMS.txt)

## Choose a language

Ukrainian is the default. Select **English** in the wizard, on the guest sign-in screen or in **Settings** at the table. You can switch while playing without leaving your seat. The choice is saved in this browser. Each participant can choose independently.

For OBS, add `?lang=en` or `?lang=uk` **before** the private `#…` part of the link. If using simplified graphics, use `?lite=1&lang=en`. The English wizard includes the language parameter in the OBS link. Set `MAFIA_LANG=en` before launching for an English Windows tray or Mac menu and an English wizard at startup.

## First game

1. Extract the entire archive. Open **MafiaHost.exe** on Windows, **MafiaHost.app** on macOS or **MafiaHost** on Linux. Leave the application running.
2. Allow LiveKit on the network you intend to use. The setup wizard opens in your browser. Select **English**. Wait for the service indicators to turn green. Cloudflare can take a few minutes to assign a temporary address and make HTTPS available. The wizard retries automatically.
3. Click **Next**, choose a format, review the roles and click **Create room**. Send players only the **Guests** link or QR code. The host panel and OBS links are private.
4. Open the host panel. Check your devices and click **Apply**. Test audio and video with a guest on a different network before dealing roles.
5. Close the lobby if needed, deal roles and confirm the deal. The host controls each phase.
6. End the session with **Stop server** in the wizard or **Quit** in the Windows tray or Mac menu. Closing a browser tab leaves the server running.

### Platform notes

- **Windows.** Extract to a writable directory such as `C:\MafiaHost`. The app is unsigned. If SmartScreen warns that it is unrecognized, verify the archive source and SHA-256. Only if you trust the verified file, use **More info → Run anyway** when available. Leave protection enabled. Stop if malware is reported. [Microsoft guidance](https://learn.microsoft.com/en-ie/windows/apps/package-and-deploy/publish-first-app)
- **Mac.** Check **Apple menu → About This Mac** for the correct chip. The build targets macOS 13 or later. Extract in Finder, move MafiaHost.app to Applications and open it. The app has an ad hoc signature and no Apple notarization. For a verified download, the first launch may require **System Settings → Privacy & Security → Open Anyway**. The hat icon reopens the panel. In Finder use **Go → Go to Folder** to open `~/Library/Application Support/MafiaHost/` for settings, games and `launcher.log`.
- **Linux.** Extract to a writable directory. Restore executable permissions if your archive tool removed them. The portable app includes LiveKit, cloudflared and the game server.
- If the wizard does not open, check `data/launcher.log` or the Mac log for the local address. The default is [127.0.0.1:3000/setup](http://127.0.0.1:3000/setup). For local testing without a tunnel, start with `LOCAL_ONLY=1`.

## Remote host and invitations

The server owner can hand over control to another person or use a tablet. A public HTTPS address is required. Leave the server running.

1. On the server computer, open **Room invitations** in the wizard or **Settings** in the local host panel.
2. Under **Remote host panel**, choose **Create private link**. Share the complete link or QR code privately. Anyone holding it can see all roles and control the match.
3. When the invited host joins, the local panel disconnects. Players and OBS keep their connections. Server configuration and updates remain local.
4. To end the handoff, select **Take back control** in the owner tab or room wizard. This disconnects the invited host and revokes their link. Closing their tab alone leaves access valid across matches and restarts.

If a link appeared on stream, use **Replace guest link** or **Replace host link**. Replacing a guest link invalidates old invitations and unused return links. Occupied seats keep their keys. Remove any uninvited person already seated. Replacing the host link invalidates previous local and remote panel links. Copy the new links including the entire fragment after `#`. The OBS address is separate.

## Camera, audio and layout

- Camera and microphone permissions are independent. Use **Request again** after dismissing a prompt. For a persistent block, change [site permissions](https://support.google.com/chrome/answer/2693767?hl=en) and check the browser’s OS permissions. OBS is receive-only.
- In **Device check**, speak and watch the meter. **Record 3 s** and play the clip to check your microphone. The test stays in browser memory. Choose **Speakers** or use system settings if the browser lacks an output picker. The selected output applies to voices, music, effects and test playback.
- **Framing and mirroring** previews your card. Fit the whole image, mirror it, zoom in and drag the image or use the horizontal and vertical sliders. **Reset framing** restores the full picture. Other participants and OBS see your framing. With adaptive cards the initial preview uses 16:9. At the table it follows your actual card. Other screens may have different proportions.
- Under **Theme and OBS scene → Table cards**, choose **Standard · 16:9** (default), **Classic · 4:3** or **Adaptive · fill the table**. The host always sees equal-priority cameras. During speeches, defense and farewell the speaker can occupy up to four ordinary slots on other screens. The grid balances the rows and keeps a stable layout as targets change.
- **Animations and transitions** are enabled by default. Open **Preview animations** in the wizard for a synthetic table. Use **Settings → Enhanced animations** to change only your browser or restore the room default. The system reduced-motion preference takes precedence. For OBS, use `?lite=1` before the private fragment.
- Browser noise suppression and automatic gain are the initial voice settings. DeepFilterNet3 is an optional on-device filter. The browser takes over if the filter is unavailable or overloaded. Disable processing if a separate audio chain already handles your voice.
- **My microphone** changes your outgoing gain up to 150%. Gold shows amplification above 100%. Other personal mixer sliders affect what you hear. Your own microphone is silent locally except when you explicitly play a test recording. Hosts can also change a player’s level for everyone.
- The client requests a wake lock while the table is visible. Battery saving can prevent it. On unstable networks it can reduce video load and try to recover automatically.

<details>
<summary>Preview the card effects</summary>

![Night actions on a demonstration table](docs/effects.gif)

</details>

## Host a match

Changing a rule, seat count, role count or timer selects **Custom**. Return to it during setup to recover your previous custom selection. See [preset definitions](shared/presets.json).

| Format | Seats | Starting roles |
|---|---:|---|
| Classic | 10 | Don, 2 Mafia, Sheriff, 6 Civilians |
| City | 12 | Don, 2 Mafia, Sheriff, Doctor, Serial Killer, Seductress, 5 Civilians |
| Show match | 8 | Don, Mafia, Sheriff, 5 Civilians |

A match can start with 4–15 guests. All special roles must fit, with the Mafia and Don together below half the table.

### Lobby and dealing

Drag cards to move or swap players. Remove vacant seats with the minus button and edit the lineup before dealing. Right-click or long-press for the player menu. A normal click selects an eligible target. The host can set fouls, adjust status, grant immunity until night and use the microphone and camera buttons on the card. A host microphone lock persists through speech, open floor and game end until the host releases it. Device choices made by the player are respected.

**Close lobby** prevents new guests from joining. Existing seat keys allow reconnection. A player can leave or the host can remove them. This frees their seat in the lobby, cancels an unfinished deal, or leaves a marked card during a match. A removed player loses the seat key. Close the lobby to prevent a new sign-in.

**Deal roles automatically** creates a private draft. Shuffle it or swap roles by dragging or using the player menu. Seat numbers stay fixed. To deal individually use **Deal roles one at a time**, select the recipient and role, then deal any remaining cards. Confirm the distribution to begin the first night. The host can monitor active cameras while players cannot see each other during the deal.

### Night

Each night pauses at **The city falls asleep**. Start introductions on the first night or advance to the first active role on subsequent nights. The host controls timing. A peaceful first night ends after introductions by default.

| Role | What to do |
|---|---|
| Seductress | Act first. Block another player’s actions for this night. Their phases still occur, but the host advances without choosing for them. The same target cannot be blocked on consecutive nights. |
| Mafia | Agree on one target with the Don. Teammates are eligible. Choose **Hold fire** if allowed. Unblocked members can still act. |
| Don | Join the team’s choice and investigate a living or eliminated player for the Sheriff on your own turn. |
| Sheriff | Investigate a living or eliminated player for Mafia membership. A positive result reveals the faction, without identifying the Don. |
| Doctor | Protect one person against both attacks. Never heal the same player on consecutive nights, even yourself. Set a self-heal limit or leave it at zero for unlimited use. If the match includes a Serial Killer, investigate separately after healing. Finding the killer does not prevent the attack. |
| Serial Killer | Attack one other player or choose **Skip attack**. The Doctor can save the target. |
| Civilian | Listen to speeches, nominate suspects and vote to eliminate the Mafia and Serial Killer. |

Choose by seat number or card. The host may propose a target. A question mark indicates a proposal, dots a choice and a number the night of a confirmed action. A player can accept or reject a proposal. The host can confirm on their behalf, subject to the same restrictions. Confirm and end the turn, review any investigation, then proceed. An eye marks confirmed knowledge. A crossed-out icon records a negative investigation. Each player gets only the information their role permits.

At **Night recap**, review the actions before clicking **Wake the city**. Protection and blocks are resolved together. Everyone sees the victims or a notice that nobody died. Both attackers use the same public shot effect. The OBS scene switches to day.

### Day, nominations and voting

1. **Discussion.** Start the day and optionally open the floor for one minute. Players can suggest suspects. The host chooses when speeches begin. The first living speaker rotates each day and must nominate someone by default.
2. **Speeches.** Nominate one other player per turn using a card or number. Change an unconfirmed choice or cancel an optional one. The host separately confirms a nomination or skip, then passes the floor. The nomination shows its author. Only the host can withdraw it after confirmation. This allows a new nomination of that person.
3. **Speaking access.** The speech bubble lets an extra player speak for the rest of the turn. It does not transfer the timer or nomination. **Give everyone the floor** applies to speeches, defenses, tie-breaks and voting until toggled off. Night rules, eliminations and manual mutes still apply.
4. **Defense.** Click **End speeches**. With multiple suspects, give each 30 seconds in nomination order. A sole suspect proceeds directly to elimination review. With no suspects, start night.
5. **Decision time.** Let players decide, then start the shared voting timer. It defaults to 5 seconds and accepts 1–120 seconds. A vote can change before the deadline. For sequential voting choose **One suspect at a time** with 3, 4 or 5 seconds each. Click once for the highlighted suspect. Wait to skip to the next one.
6. **Results.** The last nominee receives missing votes, marked as automatic. All screens show voters, suspects and counts. **Back to the table** closes the result on the host panel and OBS. Players dismiss their own copy. Reopen until night or use the voting history in the top bar.
7. **Tie.** Run a tie-break and runoff among the leaders. A second tie can eliminate nobody, all eligible tied leaders or one selected by the host. Immunity applies in both rounds.
8. **Farewell.** Each condemned player gets 30 seconds before the host confirms elimination. This includes a sole suspect. Immune players stay in the game.

Use **Claim** for a public role claim or reaction by day. Select several numbers to refer to a group. At night the living Mafia and Don have a private channel after introductions or turns start. Living players can keep private marks and notebook entries grouped by day. Click the current mark to change it. Verified marks are locked. The host’s private game log appears between undo and redo.

### Final discussion

The town wins when all Mafia and the Serial Killer are gone. The Mafia wins at parity or above if the Serial Killer is gone. The Serial Killer wins alone or with only one other survivor, even a Mafia member. The host can set a result manually.

Daytime restrictions remain until **Start discussion** dismisses the victory banner, including in OBS. Players can hide their own banner. Cards show roles and final statuses over the video, using a role portrait when video is unavailable. The summary includes the lineup, MVP and a timeline of important events.

The host and all players, including eliminated players, get one secret MVP vote each for another participant. The most votes win. Ties trigger a runoff among leaders. When everyone online has voted, the host can close a round with at least two votes despite absent participants.

**New game → Open clean lobby** retains seats, links and device settings. It permanently clears previous roles, statuses, notes, votes, history and return invitations from both game saves. Removed participants do not return.

| Host shortcuts | Action |
|---|---|
| Space / N | Timer / advance after confirmation |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| 1–9, 0, Alt+1–5 | Seats 1–15 |
| ? / Esc | Help / close dialog |

## Streaming

Add a **Browser** source in OBS, paste the private scene URL and enable **Control audio via OBS**. Start at **1920 × 1080, 60 FPS** or use the dimensions displayed in the wizard. Match the source dimensions to the chosen scene. The available sizes are 1280 × 720, 1366 × 768, 1600 × 900, 1920 × 1080, 2560 × 1440 and 3840 × 2160. Higher resolutions increase interface detail and GPU and upload requirements. Camera profiles are independent. Choose small, medium or large for the top bar. Use **M** to toggle the local OBS mixer.

- **Daytime roles** controls role labels and colored frames for all seats by day.
- **Night roles, actions and checks** is enabled by default. Viewers see dealt cards, introductions, living cameras, all roles including eliminated players, proposals and final actions. Turn it off before dealing for a spoiler-free night. Private Mafia claims remain private.
- **Introductions** show the Don separately and then the entire Mafia, including the Don, together. The group appears on the left with a shared Mafia card and the host on the right. If the Don is alone, the team introduction is skipped. Other roles appear individually.
- **Streamer** keeps an assigned player’s active microphone and camera in OBS during all phases, even after elimination. Their status remains visible. Tell them before going live. They control their own devices. Game restrictions still apply at the table.
- **Show statistics in OBS** displays a compact match summary during the final discussion. Use the same control to hide it.

### Video profiles

The first resolution is the target for ordinary seats and the second is for the speaker. Stream and Ultra default to **1080p for OBS only**. Turning this off sends the higher layer to everyone.

| Profile | OBS | Players, OBS limit on | Players, limit off |
|---|---|---|---|
| Balanced (default) | 480p / 720p | 480p / 720p | 480p / 720p |
| Economy | 180p / 720p | 180p / 720p | 180p / 720p |
| Maximum | 720p / 720p | 720p / 720p | 720p / 720p |
| Stream | 480p / 1080p | 480p / 720p | 480p / 1080p |
| Ultra | 720p / 1080p | 480p / 720p | 720p / 1080p |

Actual resolution depends on hardware and bandwidth. Sending 1080p increases CPU and upload use. Reserve Ultra for everyone for capable desktops and fast connections. Budget roughly 20 Mbps per player and 180 Mbps of host upload. Use H.264 compatibility mode if other codecs cause problems.

### Themes and sound

**Mafia · Original** is the default. **Nightclub · Golden noir** is a separate style. Art Deco, Midnight, New Year, Halloween and the unofficial **Lebiha · Studio noir** theme work with the same card effects. The [studio portraits](client/public/assets/themes/lebiga/roles.png) are inspired by guests from several streams. Roles are fictional.

Custom assets belong in `client/public/assets` before building, or `client/dist/assets` in an extracted Windows or Linux package. On Mac include assets before signing. Copy `themes/noir/roles.png` to a new lowercase theme directory. The 4 × 4 sheet has pairs of portraits in order for Civilian, Mafia, Don, Sheriff, Doctor, Serial Killer, Seductress and host.

Music starts off. The host’s music button enables playback for everyone including OBS. The initial volume is 5%. The bundled tracks are John Bartmann’s **Mellow Cafe Vibe** by day and **Jazzy Detective** at night under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). See [credits](THIRD_PARTY.md). Custom licensed tracks use phase IDs such as `music/DAY.ogg` and `music/MAFIA.mp3`. Short effects use `tick`, `foul`, `day`, `night` and `final` under `sfx/` with .ogg or .mp3 extensions. Reload after changing files.

## Recovery and troubleshooting

- Click **Check connection** in the top bar to reconnect media or recover a seat. If the session is still interrupted, try reloading the page. Use the original browser and link.
- After a host restart, launch with the same data directory and open **System → Saved games**. Speech timers resume paused. Voting deadlines keep running. The launcher can restart failed LiveKit and cloudflared processes. A backup save helps recover from file damage.
- If a temporary domain changed or a player lost their browser, open the disconnected seat’s menu and send a **Return link** privately. It expires after 10 minutes and works once. Joining replaces the old seat key.
- Without a usable save, choose **Recover a game manually** when creating a room. Invite everyone including eliminated players, set seats, statuses, roles, day and starting point, and confirm.
- Use [GitHub Issues](https://github.com/Mindfuck/MafiaHost/issues) to report problems. Include app version, OS, browser, steps and symptoms. Remove private URLs, keys, names, camera images and any sensitive log data before posting.

### Updates

**System** shows the installed version and checks the [latest GitHub release](https://github.com/Mindfuck/MafiaHost/releases/latest) on opening and every 30 minutes while visible. No GitHub token is needed. Click **Check for updates** for a manual check. Between games, review the notes and choose **Download and update**. Confirm the restart. Everyone disconnects and the temporary address may change.

The launcher verifies archive size and SHA-256 against GitHub metadata, extracts into a temporary directory and checks the app signature on Mac. Keep the app open and ensure the installation directory is writable. Games and configuration stay in the data directory. Docker and source deployments use manual updates.

## Networking and a permanent Cloudflare address

The [Cloudflare tunnel](https://developers.cloudflare.com/tunnel/concepts/routing/) carries HTTPS and WebSocket signaling. WebRTC media takes a separate path. A green wizard confirms that the LiveKit API responds and the public domain reaches this server. Test a remote participant before streaming.

- For a working lobby with no media, check [LiveKit ports](https://docs.livekit.io/transport/self-hosting/ports-firewall/). Media usually needs UDP **7882** or fallback TCP **7881** reachable on the server. Check the actual ports beside LiveKit and in the log. Configure the router if required. Keep the wizard and LiveKit signaling port 7880 on loopback.
- On Mac check local network permissions for both the app and browser and incoming connections for LiveKit. Compare a second local browser with an external guest.
- If your ISP uses CGNAT, consider a VPS with a reachable public address. TURN can help restricted guests if the relay can reach LiveKit. For [coturn](https://github.com/coturn/coturn), enter a URL such as `turn:relay.example.com:3478?transport=udp` and temporary credentials intended for participant browsers. The wizard tests for a relay candidate.
- Quick Tunnels need no domain. Their address changes on restart. Use a named tunnel for a permanent URL.

### 1. Connect a registered domain

For this example use `example.org` for the domain and `game.example.org` for the game. Replace both with your own names. Leave the app running.

1. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/). Select your account and domain. If it is already **Active**, continue to the tunnel.
2. Back up DNS records and current nameservers at your registrar. Changes affect the whole domain including websites and email. Keep the existing registration.
3. Add the bare domain in Cloudflare, run the DNS scan and choose a plan. Compare the scanned records with the backup. Restore missing A, AAAA, CNAME, MX and TXT records. Set mail server addresses to DNS only. Check the website, www and mail verification records. Keep the game subdomain free.
4. Continue to activation and copy both assigned nameservers. If DNSSEC is enabled, follow the registrar’s procedure to disable it and wait for the old DS record to disappear before changing nameservers.
5. At the registrar, choose custom nameservers and replace the existing list with the two assigned names. Save the change. In Cloudflare, check nameservers and wait for **Active**. Test the website and email. If you previously used DNSSEC, re-enable it in Cloudflare and provide the new DS data to your registrar.

### 2. Connect the tunnel to the game

1. In the same account open **Networking → Tunnels → Create a tunnel**. Name it, for example `mafia-home`, then select **Create Tunnel**. You may also open an existing game tunnel.
2. Open **Overview → Tunnel token**. If you only see an installation command, select your OS and copy just the long token following `--token` or `service install`. Omit quotes. The app already contains cloudflared.
3. In **System → Custom domain and TURN**, enter `game.example.org` without protocol, port or path. Paste the token into **Tunnel token**. Keep it private. Leave TURN blank if unused.
4. Select **Save and check** once. Return to Cloudflare and wait for the connector. Choose **Continue** if offered. **Healthy** means the connector is online. The game’s HTTPS test may still be waiting for a route.

### 3. Route the public hostname

1. In the tunnel choose **Routes → Add route → Published application**, or edit the existing route.
2. Set **Subdomain** to `game`, **Domain** to `example.org` and leave **Path** blank. Use the same hostname as the wizard.
3. Set the service URL to `http://127.0.0.1:3000`, replacing 3000 with the wizard’s actual port. In a two-field form choose **HTTP** and enter `127.0.0.1:3000`. Omit the setup path and room links.
4. Save the route. Cloudflare creates the DNS record. For a name conflict choose a free subdomain and update the wizard too. Preserve existing website records.
5. Wait for **Public HTTPS tunnel** to turn green. Create a room and test the guest link on another device.

**1033 or Inactive** means you should check the running connector, token and outbound port 7844. **502** calls for checking the route’s HTTP scheme, port and local server. For **Healthy** with HTTPS pending, check domain activation, route, DNS and certificate. Use **Random HTTPS link** for a temporary fallback. Clear the domain and token and save to keep temporary mode after a restart. Update invitations when the address changes.

## Server and development

For Linux with Docker Compose, run from the repository root.

```sh
docker compose -f infra/docker-compose.yml up -d --build
docker compose -f infra/docker-compose.yml logs -f
```

The host-network container runs the three services. Fastify serves static assets and a named volume holds data. To reach the private wizard from your PC, use `ssh -L 3000:127.0.0.1:3000 user@vps` and open [the local wizard](http://127.0.0.1:3000/setup?lang=en). Stop with `docker compose -f infra/docker-compose.yml down`.

For development use Node.js 22.16+ and npm. Rebuild after client changes.

```sh
npm ci
npm test
npm run build
npm start
```

By default set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` for an external LiveKit instance. For local Linux testing put [livekit-server](https://github.com/livekit/livekit/releases/tag/v1.14.1) in `bin/` and run `MAFIA_PORTABLE=1 LOCAL_ONLY=1 npm start`. Install Chromium with `npx playwright install chromium`. With the server running, use `npm run browser`, `node tests/devices.mjs`, `node tests/i18n.mjs` and `node tests/lobby.mjs`. Tests create rooms and browser tests use simulated devices.

On Linux x64 build Windows and Linux ZIPs using `python3 infra/package.py` after the npm build. Install Python 3, curl and the Go version in [go.mod](launcher/go.mod). Packaging verifies LiveKit and cloudflared, builds the Bun server and Go launcher and writes archives under `release/`.

On Mac install Xcode command-line tools, Go, Python 3.12 and Node.js. After the npm build use `python3 infra/package.py macos` for the current architecture. [GitHub Actions](.github/workflows/macos.yml) builds both architectures and runs the Mac startup checks.

## Privacy

Keep the data directory private. It contains local credentials, network configuration, game saves, roles and seat tokens. Never share a used installation directory. The server does not record video or sound. Rehearse with all participants before streaming and verify the roles and audio visible to OBS. See [third-party notices](THIRD_PARTY.md).
