# Shadows of the Subconscious — Expansion Soundtrack Manifest

Generated via Google Flow Music (`fmusic`, model **Lyria 4**, `--instrumental --format wav`).
All tracks share a cohesive **dream-noir chamber** aesthetic (D minor / Fmaj7 relative key, **80 BPM** for loops), distinct from the base game's nocturnal reverie tracks.

## Credit Accounting

- Credits before: **30,539**
- Credits after: **30,514**
- Total spent: **25 credits** (6 tracks generated on first try, 0 retries)

## Reproducible Encoding Pipeline

Run `node scripts/build-expansion-audio.mjs --force` to transcode raw archival WAVs from `assets/music-raw/expansion/<key>/` into shipping MP3s under `src/assets/music/expansion/`.

- **Format:** MP3 (`libmp3lame`, 44,100 Hz, stereo, Xing/LAME gapless headers, metadata stripped)
- **Loops (`exp_core`, `exp_bright`, `exp_dark`, `exp_terror`):** 48.0s (16 bars at 80 BPM), 3.0s (1 bar) equal-power (`qsin`) tail-to-head crossfade wrap, `loudnorm=I=-18:TP=-1.5:LRA=11`, `alimiter=limit=0.92`, **80 kbps**.
  - Subtle layer EQ: `exp_bright` uses `highpass=f=120`; `exp_dark` uses `lowpass=f=4500`.
- **Stingers (`exp_wake_bright`, `exp_wake_dark`):** non-loop, `loudnorm=I=-18:TP=-1.5:LRA=11`, `alimiter=limit=0.92`, **96 kbps**.
  - `exp_wake_bright`: 0.0–9.0s (0.08s fade-in, 2.4s `qsin` fade-out).
  - `exp_wake_dark`: 0.8–8.8s (8.0s, skips 0.8s quiet pre-swell and resolves cleanly before second strike at 9.0s; 0.06s fade-in, 2.2s `qsin` fade-out).

## Track Prompts & Clip IDs

### 1. `exp_core.mp3` — *Whispering Depths* (Loop)
- **Clip ID:** `ee72def4-a73a-4773-a5cd-4b74f424dcb9`
- **Raw file:** `exp_core/whispering-depths_ee72def4.wav` (209.01s, 32,771,702 bytes)
- **Web URL:** https://www.flowmusic.app/song/ee72def4-a73a-4773-a5cd-4b74f424dcb9
- **Input prompt:**
  > Atmospheric dream-noir chamber soundtrack in D minor at a steady 80 BPM, instrumental only, no vocals, no drums, seamless loopable ambient texture with steady volume from start to finish. Features low tarnished celesta motifs, eerie bowed glass harmonica harmonics, distant muted felt piano playing sparse psychological chords, warm dark cello pedal tone, and subtle hushed vintage tape hiss. Darker, more introspective and mysterious than a lullaby. Designed to loop continuously for a subconscious exploration tabletop card game, no sudden ending or fade to silence.

### 2. `exp_bright.mp3` — *Luminous Sanctuary* (Loop)
- **Clip ID:** `d78aae49-c312-4f7e-9c35-4b3e708f469c`
- **Raw file:** `exp_bright/luminous-sanctuary_d78aae49.wav` (170.65s, 40,138,358 bytes)
- **Web URL:** https://www.flowmusic.app/song/d78aae49-c312-4f7e-9c35-4b3e708f469c
- **Input prompt:**
  > Fragile luminous sanctuary chamber music in F major seventh and D minor at a steady 80 BPM, instrumental only, no vocals, no drums, seamless loopable texture with steady volume. Features warm delicate harp harmonics, soft breathy solo clarinet and alto flute woodwinds, fragile glassy celesta overtones, bittersweet starlight chords on distant muted piano, and gentle bowed glass shimmer. Ethereal, tender yet melancholy dream-noir mood for safe moments inside a dark subconscious dreamscape. Designed to loop continuously with no sudden ending or fade to silence.

### 3. `exp_dark.mp3` — *Subconscious Shadow* (Loop)
- **Clip ID:** `f453fbe9-7eba-4bb7-8d63-7cf0988dcb25`
- **Raw file:** `exp_dark/subconscious-shadow_f453fbe9.wav` (136.82s, 26,277,494 bytes)
- **Web URL:** https://www.flowmusic.app/song/f453fbe9-7eba-4bb7-8d63-7cf0988dcb25
- **Input prompt:**
  > Unsettling subconscious shadow tension underscore in D minor at a steady 80 BPM, instrumental only, no vocals, no heavy rock drums, seamless loopable texture with steady volume. Features a deep muffled sub-bass pulse, muted tremolo solo cello, off-kilter antique music box playing sparse minor-ninth arpeggios, haunting bowed glass dissonances, and faint distant echoing chimes and ghostly footsteps in a vast cavernous hallway. Psychological dream-noir dread, restrained yet creeping unease. Designed to loop continuously with no sudden ending or fade to silence.

### 4. `exp_terror.mp3` — *Horologium* (Loop)
- **Clip ID:** `bda77a81-3ff9-4443-a716-7ff631a41b3c`
- **Raw file:** `exp_terror/horologium_bda77a81.wav` (96.16s, 18,470,518 bytes)
- **Web URL:** https://www.flowmusic.app/song/bda77a81-3ff9-4443-a716-7ff631a41b3c
- **Input prompt:**
  > Intense psychological dread boss theme in D minor at a steady 80 BPM, instrumental only, no vocals, seamless loopable high-tension layer with steady intensity. Features sharp relentless ticking antique clockwork percussion, screeching dissonant bowed metal and sul ponticello strings, deep menacing low brass and distorted cello drone, erratic muted piano bass clusters, and claustrophobic subconscious heartbeat pulse. Night terror dream-noir boss encounter atmosphere, urgent and terrifying yet refined chamber orchestration. Designed to loop continuously with no sudden ending or fade to silence.

### 5. `exp_wake_bright.mp3` — *Fragile Dawn* (Stinger, non-loop)
- **Clip ID:** `4ee043a0-c1be-445d-aeef-87f4763f9af1`
- **Raw file:** `exp_wake_bright/fragile-dawn_4ee043a0.wav` (19.16s, 3,686,518 bytes)
- **Web URL:** https://www.flowmusic.app/song/4ee043a0-c1be-445d-aeef-87f4763f9af1
- **Input prompt:**
  > Short 10-second bittersweet triumphant waking stinger cue in F major seventh, instrumental only, no vocals. Opens immediately on the first beat with a delicate rising harp and celesta arpeggio, warm solo woodwind and soft muted felt piano resolving into a luminous fragile dawn chord with subtle bowed glass overtone, lingering gracefully to a quiet natural ring-out.

### 6. `exp_wake_dark.mp3` — *Eclipsed Stinger* (Stinger, non-loop)
- **Clip ID:** `7569b68c-c244-464e-800b-96ee4ce54563`
- **Raw file:** `exp_wake_dark/eclipsed-stinger_7569b68c.wav` (19.16s, 3,686,518 bytes)
- **Web URL:** https://www.flowmusic.app/song/7569b68c-c244-464e-800b-96ee4ce54563
- **Input prompt:**
  > Short 10-second haunting eclipsed waking stinger cue in D minor with minor-second shadow tension, instrumental only, no vocals. Opens immediately on the first beat with a stark deep antique clock chime and dark solo cello descent, dissonant glass harmonica shimmer, muted felt piano resolving to an unresolved hollow minor-ninth chord that lingers uneasily into silence.
