# Demo video script (2 to 3 minutes)

What the video must show, in order, with what to say. It runs on the live site,
<https://knitpad.jagratarora.com>, so every claim is something a viewer can try.

## Recorded by script (D65)

The published video is recorded by `e2e/demo/demo.spec.ts`, which follows this script with two
browsers side by side. Its captions, in `e2e/demo/captions.json`, are burned in and also read
aloud by a local text-to-speech voice over a generated music bed (D65). To record it again:

1. Read the captions aloud first (Piper; any tool that writes one WAV per line works) and note
   each line's length in a JSON array of `{ "text", "seconds" }`.
2. Wake the server (`curl https://knitpad-sync.jagratarora.com/health`), then make an account on
   it: `fly ssh console -a knitpad-sync -C "node apps/sync/src/bench-account.ts --name=Jagrat"`.
3. Set `KNITPAD_DEMO_EMAIL`, `KNITPAD_DEMO_PASSWORD` and `KNITPAD_DEMO_NARRATION` (the lengths
   file), then run `npm run demo:record` (needs ffmpeg on the PATH, or `FFMPEG=<path>`). Each scene
   lasts until its line is spoken. It takes about five minutes and deletes the account at the end,
   also when a step fails.
4. The result is `e2e/demo/out/knitpad-demo.mp4` (git-ignored, silent), with `captions.srt` beside
   it; mix the voice in at each caption's start, 0.35 s late, and the music under it.

The scenes below are what a recording by hand would follow; the scripted one leaves out the board
scene and shares an edit link instead of a view link, so the guest can type.

## Before recording

- Two browser windows side by side, each 960 px wide or so. Window A is a normal profile; window B is a
  second profile (or another browser) so it has its own storage. Keep DevTools docked at the bottom
  of each, Network tab open, so "Offline" is one click.
- One account, already confirmed. Sign in to it in both windows. Warm the sync server first: open
  <https://knitpad-sync.jagratarora.com/health> (the Fly machine sleeps when idle and takes a few
  seconds to start).
- In window A: a published workspace (account menu shows it synced) with a note called "Trip plan"
  of five or six short paragraphs, and a board called "Launch" with three columns and a few cards.
  Open the note's **History** once and use **Name this version** to save "First draft", so there is
  a named version to restore.
- A private window for the share-link guest.
- Screen recorder at 1080p; system notifications off; zoom the browsers to 110% so text reads on a
  phone.

## Script

| Time      | Show                                                                                                                                                                                                            | Say                                                                                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:12 | Window A, the start page, then "Trip plan".                                                                                                                                                                     | "knitpad is a local-first notes and boards app. Everything lives in your browser first, so it works with no network and no account."                |
| 0:12–0:35 | Window A: DevTools **Offline**. Type a new sentence, reload the page: the note and the sentence are still there.                                                                                                | "I'm offline. Edits save to IndexedDB on every keystroke, and the app itself is cached by a service worker, so even a reload works."                |
| 0:35–1:00 | Both windows online, same note. Type in A, then in B. Point at the coloured cursors and the avatars at the top.                                                                                                 | "Online, two devices edit live. Each one has a full copy of the document; the server only relays and stores Yjs updates. These are live cursors."   |
| 1:00–1:40 | Both windows **Offline**. In A, rewrite the first paragraph; in B, add a sentence to the same paragraph and bold a word. Open "Launch": in A move a card to Done, in B rename that card. Turn both back online. | "Now both are offline and change the same paragraph and the same card. When they reconnect there's no conflict dialog: both copies converge."       |
|           | Wait for the sync indicator, then show both windows identical: paragraph and card.                                                                                                                              | "That's a CRDT. It's tested with three browsers partitioned at random, and with property tests over thousands of random edit histories."            |
| 1:40–2:05 | Window A: **Share**, choose **View**, **Create link**, copy it. Paste into the private window: the workspace opens read-only; open "Trip plan". Back in A, **Revoke**: the guest is cut off at once.            | "Share links are view or edit, expire, and can be revoked. The server enforces the role; a viewer's writes are dropped, not just hidden in the UI." |
| 2:05–2:30 | Window A, "Trip plan": **History**, pick "First draft", preview it, **Restore this version**. Then undo: the restore is taken back.                                                                             | "Version history. Restoring is a forward edit that syncs like any other, so it's one undo step and never rewinds anyone else."                      |
| 2:30–2:50 | Window A **Offline**. Ctrl+K (Cmd+K on a Mac), type a question in plain words, such as "where are we staying". Pick the result: it opens the note at that paragraph.                                            | "Search by meaning runs entirely on this device: a small embedding model in a Web Worker. With the network off it still works, and no text leaves." |
| 2:50–3:00 | The README's results table.                                                                                                                                                                                     | "Every number in the write-up comes from a measured run in the repo. Link below."                                                                   |

## After recording

- Trim dead time while syncing; keep the reconnect moment real time, so it's clearly not edited.
- Captions: burn in the "Say" lines (the video should work muted).
- Upload unlisted; put the link in the README and the blog post.
