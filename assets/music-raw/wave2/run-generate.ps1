$ErrorActionPreference = "Continue"
$fmusic = "C:/Users/Medo/.local/bin/fmusic.exe"
$baseOut = "d:/prog_src/Dream/assets/music-raw/wave2"
$logFile = Join-Path $baseOut "generate.log"

# Wave 2 ("Architects of the Liminal") Flow Music (Lyria 4) generation manifest.
# Mirrors assets/music-raw/expansion/run-generate.ps1.
# Clip IDs recorded in assets/music-raw/wave2/<key>/*.json:
#   liminal_core        -> 91fdbf20-f39e-406d-94fc-87206d5b147e
#   liminal_bright      -> 4096fb1c-0bca-4942-bb35-ef2c6349a821
#   liminal_dark        -> 48b8fb03-1e19-4fdd-9076-f64c5270072b
#   liminal_terror      -> f1393c97-f1f5-4a7c-97d7-748d8a20502f
#   liminal_wake_bright -> 7e1bf51e-eec8-45fc-a0bd-1d0df6653337
#   liminal_wake_dark   -> bfc54fe6-5eba-43c9-82f7-63eb70a8b1b7
# Note: fmusic metadata JSON records op_type="lyria__generate_song" without the model version string;
# model selection is pinned here via `-m "Lyria 4"`.

"=== START $(Get-Date -Format o) ===" | Out-File -FilePath $logFile -Encoding utf8
"--- CREDITS BEFORE ---" | Add-Content -Path $logFile -Encoding utf8
& $fmusic credits 2>&1 | Out-String | Add-Content -Path $logFile -Encoding utf8

$tracks = @(
  @{
    key = "liminal_core"
    title = "Liminal Core"
    prompt = "This is a serene, mysterious, and atmospheric ambient score piece composed in a minor key with a clean, warm, and polished studio production. The track is purely instrumental with no vocals and no drums, characterized by a dreamy, contemplative mood of quiet wonder. The arrangement is built around delicate, soft celesta melodies, the warm, crystalline resonance of a glass harp, and muted felt piano chords, grounded by deep, velvet-toned string section swells and a subtle, distant clockwork mechanical tick that provides a gentle temporal pulse. The track's structure is dynamic yet seamless, flowing smoothly from an intimate piano and celesta introduction into lush, layered textures of glass harp and warm sustained strings before gently resolving for loopable playback. The production is clean, polished, and high-fidelity, featuring a focused, centered mix with spacious, natural reverb that creates a vast sense of depth and three-dimensional space."
  },
  @{
    key = "liminal_bright"
    title = "Liminal Bright"
    prompt = "This is a purely instrumental luminous lucid dream ambient piece with a hopeful, soaring sunrise atmosphere and no vocals or drums. The arrangement is delicately woven around a warm music box melody, shimmering glass harp resonances, and sparkling acoustic fingerpicked guitar harmonics. These melodic elements float effortlessly above soft, airy string swells and lush atmospheric synthesizer pads that provide an expansive harmonic foundation. Composed at 80 BPM, the track's structure is dynamic, evolving seamlessly from a gentle introductory motif through rising melodic interplay and soaring harmonic crests designed for seamless loopable game background music. The production is clean, polished, and high-fidelity, featuring a focused, centered mix with spacious, ethereal reverb that creates vast sonic depth."
  },
  @{
    key = "liminal_dark"
    title = "Liminal Dark"
    prompt = "This is a purely instrumental melancholic and eerie ambient score piece with no vocals, characterized by a haunting sense of nostalgic unease and designed as seamless background music. The track is driven by a delicate, muted felt piano playing sparse, unresolved chords and lingering melodic fragments, underpinned by a continuous, low bowed cello drone. Hollow reverberant glass chimes gently drift through the arrangement, layered over a subtle, continuous distant rain texture, completely free of drums or percussion. The track's structure is dynamic yet hypnotic, shifting gradually between quiet, reverberant felt piano phrases, deep cello swells, and sparse glassy textures. The production is clean, polished, and atmospheric, featuring a focused, centered mix with deep, cavernous reverb and delicate stereo panning on the glass chimes."
  },
  @{
    key = "liminal_terror"
    title = "Liminal Terror"
    prompt = "This is an ominous and surreal ambient boss tension score piece composed in a dark minor tonality, characterized by an atmosphere of breathless dread and psychological horror. The track is purely instrumental with no vocals, maintaining a steady, suspenseful 80 BPM tempo designed for seamless looping in a game environment. The arrangement is anchored by a deep sub-bass pulse, echoing heartbeat-like timpani swells, and scraping sul ponticello acoustic strings that generate unsettling metallic textures. These elements are interwoven with warped brass textures and eerie clockwork chimes that evoke an uncanny, liminal sensation. The piece's dynamic structure moves from an eerie, suspended atmospheric opening into waves of creeping rhythmic tension and nightmarish orchestral swells, before receding into a tense, cyclical drone. The production is clean, polished, and high-fidelity, featuring a focused, centered low-end mix with spacious, cavernous reverb that enhances the haunting sense of scale and claustrophobia."
  },
  @{
    key = "liminal_wake_bright"
    title = "Liminal Wake Bright"
    prompt = "This is a serene and peaceful instrumental morning stinger piece with a clean, polished, and warm production, containing no vocals. The arrangement opens with a gentle, ascending harp arpeggio that blooms into a warm, sustained string chord, accompanied by a delicate celesta shimmer that rings out into peaceful closure. The instrumentation remains purely acoustic and atmospheric, without any drums or percussion. The track's structure is brief and dynamic, transitioning smoothly from the ascending harp flourish to the warm orchestral swell and soft glockenspiel-like celesta sparkle. The production is clean, polished, and high-fidelity, featuring a focused, centered mix with spacious, natural reverb that enhances the luminous, tranquil atmosphere."
  },
  @{
    key = "liminal_wake_dark"
    title = "Liminal Wake Dark"
    prompt = "This is a purely instrumental dark ambient and horror stinger with a haunting, unsettling mood and a clean, polished, high-fidelity production, containing no vocals. The piece is built around sharp, dissonant bowed acoustic textures and metallic screech effects that rapidly swell into an abrupt, jarring impact. This tension instantly resolves into a deep, reverberant low orchestral tolling bell accompanied by hollow, swirling synthesized wind textures and dark sub-bass decay. The structure is dynamic and brief, moving immediately from sharp, rising discord to a resonant, lingering atmospheric decay that fades into unsettling silence. The production is clean and polished, featuring a focused, centered mix with extensive reverb and spatial depth that emphasizes the chilling hollow decay."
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
