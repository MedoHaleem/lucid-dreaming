$ErrorActionPreference = "Continue"
$fmusic = "C:/Users/Medo/.local/bin/fmusic.exe"
$baseOut = "d:/prog_src/Dream/assets/music-raw/expansion"
$logFile = Join-Path $baseOut "generate.log"

"=== START $(Get-Date -Format o) ===" | Out-File -FilePath $logFile -Encoding utf8
"--- CREDITS BEFORE ---" | Add-Content -Path $logFile -Encoding utf8
& $fmusic credits 2>&1 | Out-String | Add-Content -Path $logFile -Encoding utf8

$tracks = @(
  @{
    key = "exp_core"
    title = "Shadows Core"
    prompt = "Atmospheric dream-noir chamber soundtrack in D minor at a steady 80 BPM, instrumental only, no vocals, no drums, seamless loopable ambient texture with steady volume from start to finish. Features low tarnished celesta motifs, eerie bowed glass harmonica harmonics, distant muted felt piano playing sparse psychological chords, warm dark cello pedal tone, and subtle hushed vintage tape hiss. Darker, more introspective and mysterious than a lullaby. Designed to loop continuously for a subconscious exploration tabletop card game, no sudden ending or fade to silence."
  },
  @{
    key = "exp_bright"
    title = "Shadows Sanctuary"
    prompt = "Fragile luminous sanctuary chamber music in F major seventh and D minor at a steady 80 BPM, instrumental only, no vocals, no drums, seamless loopable texture with steady volume. Features warm delicate harp harmonics, soft breathy solo clarinet and alto flute woodwinds, fragile glassy celesta overtones, bittersweet starlight chords on distant muted piano, and gentle bowed glass shimmer. Ethereal, tender yet melancholy dream-noir mood for safe moments inside a dark subconscious dreamscape. Designed to loop continuously with no sudden ending or fade to silence."
  },
  @{
    key = "exp_dark"
    title = "Shadows Tension"
    prompt = "Unsettling subconscious shadow tension underscore in D minor at a steady 80 BPM, instrumental only, no vocals, no heavy rock drums, seamless loopable texture with steady volume. Features a deep muffled sub-bass pulse, muted tremolo solo cello, off-kilter antique music box playing sparse minor-ninth arpeggios, haunting bowed glass dissonances, and faint distant echoing chimes and ghostly footsteps in a vast cavernous hallway. Psychological dream-noir dread, restrained yet creeping unease. Designed to loop continuously with no sudden ending or fade to silence."
  },
  @{
    key = "exp_terror"
    title = "Shadows Terror"
    prompt = "Intense psychological dread boss theme in D minor at a steady 80 BPM, instrumental only, no vocals, seamless loopable high-tension layer with steady intensity. Features sharp relentless ticking antique clockwork percussion, screeching dissonant bowed metal and sul ponticello strings, deep menacing low brass and distorted cello drone, erratic muted piano bass clusters, and claustrophobic subconscious heartbeat pulse. Night terror dream-noir boss encounter atmosphere, urgent and terrifying yet refined chamber orchestration. Designed to loop continuously with no sudden ending or fade to silence."
  },
  @{
    key = "exp_wake_bright"
    title = "Shadows Wake Bright"
    prompt = "Short 10-second bittersweet triumphant waking stinger cue in F major seventh, instrumental only, no vocals. Opens immediately on the first beat with a delicate rising harp and celesta arpeggio, warm solo woodwind and soft muted felt piano resolving into a luminous fragile dawn chord with subtle bowed glass overtone, lingering gracefully to a quiet natural ring-out."
  },
  @{
    key = "exp_wake_dark"
    title = "Shadows Wake Dark"
    prompt = "Short 10-second haunting eclipsed waking stinger cue in D minor with minor-second shadow tension, instrumental only, no vocals. Opens immediately on the first beat with a stark deep antique clock chime and dark solo cello descent, dissonant glass harmonica shimmer, muted felt piano resolving to an unresolved hollow minor-ninth chord that lingers uneasily into silence."
  }
)

foreach ($t in $tracks) {
  $outDir = Join-Path $baseOut $t.key
  New-Item -ItemType Directory -Force -Path $outDir | Out-Null
  $existing = Get-ChildItem -Path $outDir -Filter "*.wav" -ErrorAction SilentlyContinue
  if ($existing) {
    "[SKIP] $($t.key) already has $($existing.Name)" | Add-Content -Path $logFile -Encoding utf8
    continue
  }
  "[GEN] $($t.key) $(Get-Date -Format o)" | Add-Content -Path $logFile -Encoding utf8
  $output = & $fmusic --json generate $t.prompt --instrumental -m "Lyria 4" --format wav --timeout 300 -o $outDir 2>&1
  $code = $LASTEXITCODE
  "[EXIT] $($t.key) code=$code" | Add-Content -Path $logFile -Encoding utf8
  ($output | Out-String) | Add-Content -Path $logFile -Encoding utf8
  if ($code -ne 0) {
    "[RETRY] $($t.key) $(Get-Date -Format o)" | Add-Content -Path $logFile -Encoding utf8
    $output2 = & $fmusic --json generate $t.prompt --instrumental -m "Lyria 4" --format wav --timeout 300 -o $outDir 2>&1
    $code2 = $LASTEXITCODE
    "[EXIT2] $($t.key) code=$code2" | Add-Content -Path $logFile -Encoding utf8
    ($output2 | Out-String) | Add-Content -Path $logFile -Encoding utf8
  }
}

"--- CREDITS AFTER ---" | Add-Content -Path $logFile -Encoding utf8
& $fmusic credits 2>&1 | Out-String | Add-Content -Path $logFile -Encoding utf8
"=== DONE $(Get-Date -Format o) ===" | Add-Content -Path $logFile -Encoding utf8
